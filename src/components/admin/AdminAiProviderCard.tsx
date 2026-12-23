import { useEffect, useState } from 'react';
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
} from 'lucide-react';
import type { Language } from '../../lib/commerce';
import { getActiveBearerToken } from '../../lib/supabaseService';
import { toReadableErrorMessage } from '../../lib/readableError';

interface PublicAiConfig {
  provider: 'gemini' | 'openai_compatible' | 'custom_http';
  model: string;
  baseUrl: string;
  authHeaderMode: 'bearer' | 'x_api_key' | 'custom_header';
  customHeaderName: string;
  hasApiKey: boolean;
  maskedApiKey: string;
  source: 'database' | 'env' | 'none';
}

interface AdminAiProviderCardProps {
  lang: Language;
  onDictateText?: (transcript: string) => void;
}

export function AdminAiProviderCard({ lang, onDictateText }: AdminAiProviderCardProps) {
  const [provider, setProvider] = useState<'gemini' | 'openai_compatible' | 'custom_http'>('gemini');
  const [model, setModel] = useState('gemini-2.5-flash');
  const [baseUrl, setBaseUrl] = useState('');
  const [authHeaderMode, setAuthHeaderMode] = useState<'bearer' | 'x_api_key' | 'custom_header'>('bearer');
  const [customHeaderName, setCustomHeaderName] = useState('X-API-Key');
  const [apiKeyInput, setApiKeyInput] = useState('');
  const [showKey, setShowKey] = useState(false);
  const [summary, setSummary] = useState<PublicAiConfig | null>(null);
  const [busy, setBusy] = useState(false);
  const [testing, setTesting] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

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
      if (data.config) {
        setSummary(data.config);
        setProvider(data.config.provider);
        setModel(data.config.model);
        setBaseUrl(data.config.baseUrl);
        setAuthHeaderMode(data.config.authHeaderMode);
        setCustomHeaderName(data.config.customHeaderName || 'X-API-Key');
      }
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

  async function handleSave(clearApiKey = false) {
    setBusy(true);
    setErrorMsg('');
    setStatusMsg('');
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
          action: 'save',
          provider,
          model: model.trim(),
          baseUrl: baseUrl.trim(),
          authHeaderMode,
          customHeaderName: customHeaderName.trim() || 'X-API-Key',
          ...(clearApiKey ? { clearApiKey: true, apiKey: '' } : apiKeyInput.trim() ? { apiKey: apiKeyInput.trim() } : {}),
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        config?: PublicAiConfig;
        error?: unknown;
      };
      if (!res.ok) {
        throw new Error(toReadableErrorMessage(data, 'Failed to save AI provider config.'));
      }
      if (data.config) setSummary(data.config);
      setApiKeyInput('');
      setStatusMsg(
        clearApiKey
          ? 'Saved API key cleared.'
          : 'AI provider configuration saved securely.'
      );
    } catch (err) {
      setErrorMsg(toReadableErrorMessage(err, 'Could not save AI provider settings.'));
    } finally {
      setBusy(false);
    }
  }

  async function handleTestConnection() {
    setTesting(true);
    setErrorMsg('');
    setStatusMsg('');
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
          action: 'test_connection',
          testConfig: {
            provider,
            model: model.trim(),
            baseUrl: baseUrl.trim(),
            authHeaderMode,
            customHeaderName: customHeaderName.trim() || 'X-API-Key',
            ...(apiKeyInput.trim() ? { apiKey: apiKeyInput.trim() } : {}),
          },
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        latencyMs?: number;
        replyPreview?: string;
        error?: unknown;
      };
      if (!res.ok || !data.ok) {
        throw new Error(toReadableErrorMessage(data, 'Connection test failed.'));
      }
      setStatusMsg(
        `Connection OK (${data.latencyMs ?? 0}ms) · Reply: "${data.replyPreview || 'OK'}"`
      );
    } catch (err) {
      setErrorMsg(toReadableErrorMessage(err, 'Connection test failed.'));
    } finally {
      setTesting(false);
    }
  }

  async function handleStartDictation() {
    setErrorMsg('');
    try {
      if (navigator.mediaDevices?.getUserMedia) {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        stream.getTracks().forEach((t) => t.stop());
        setMicStatus('granted');
      }
    } catch {
      setMicStatus('denied');
      setErrorMsg(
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
      setErrorMsg('Voice dictation requires Chrome or Edge SpeechRecognition support.');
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
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="font-display text-lg font-semibold text-dp-ink flex items-center gap-2">
            <KeyRound className="w-4 h-4 text-dp-accent-deep" />
            <span>
              {lang === 'bn' ? 'প্লাগেবল AI প্রোভাইডার (SSRF-সেফ)' : 'Pluggable AI Provider Settings'}
            </span>
          </h3>
          <p className="text-[11px] text-dp-ink-soft mt-0.5">
            {lang === 'bn'
              ? 'Gemini, OpenAI-Compatible বা কাস্টম HTTPS এন্ডপয়েন্ট নিরাপদে যুক্ত করুন। API কী কখনো ব্রাউজারে ফেরত পাঠানো হয় না।'
              : 'Swap between Gemini, OpenAI-Compatible (OpenRouter/Groq/DeepSeek), or custom HTTPS endpoints. Keys stay write-only on the server.'}
          </p>
        </div>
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

      <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
        <div>
          <label className="block text-dp-ink-soft mb-1">Provider</label>
          <select
            value={provider}
            onChange={(e) =>
              setProvider(e.target.value as 'gemini' | 'openai_compatible' | 'custom_http')
            }
            className="atelier-input text-xs py-2"
          >
            <option value="gemini">Google Gemini</option>
            <option value="openai_compatible">OpenAI-Compatible (/v1/chat/completions)</option>
            <option value="custom_http">Custom HTTPS Endpoint</option>
          </select>
        </div>

        <div>
          <label className="block text-dp-ink-soft mb-1">Model Name</label>
          <input
            type="text"
            value={model}
            onChange={(e) => setModel(e.target.value)}
            placeholder={provider === 'gemini' ? 'gemini-2.5-flash' : 'gpt-4o-mini'}
            className="atelier-input text-xs py-2 font-mono-num"
          />
        </div>

        <div>
          <label className="block text-dp-ink-soft mb-1">Auth Header Mode</label>
          <select
            value={authHeaderMode}
            onChange={(e) =>
              setAuthHeaderMode(e.target.value as 'bearer' | 'x_api_key' | 'custom_header')
            }
            className="atelier-input text-xs py-2"
          >
            <option value="bearer">Authorization: Bearer</option>
            <option value="x_api_key">x-api-key</option>
            <option value="custom_header">Custom Header</option>
          </select>
        </div>
      </div>

      {provider !== 'gemini' && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
          <div className={authHeaderMode === 'custom_header' ? 'md:col-span-2' : 'md:col-span-3'}>
            <label className="block text-dp-ink-soft mb-1">HTTPS Endpoint URL</label>
            <input
              type="url"
              value={baseUrl}
              onChange={(e) => setBaseUrl(e.target.value)}
              placeholder="https://openrouter.ai/api/v1"
              className="atelier-input text-xs py-2 font-mono-num"
            />
          </div>
          {authHeaderMode === 'custom_header' && (
            <div>
              <label className="block text-dp-ink-soft mb-1">Custom Header Name</label>
              <input
                type="text"
                value={customHeaderName}
                onChange={(e) => setCustomHeaderName(e.target.value)}
                placeholder="X-API-Key"
                className="atelier-input text-xs py-2 font-mono-num"
              />
            </div>
          )}
        </div>
      )}

      <div className="space-y-1.5 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label className="text-dp-ink-soft">
            API Key (write-only){' '}
            {summary?.hasApiKey && (
              <span className="text-emerald-700 font-mono-num ml-1">
                · Key Saved ({summary.maskedApiKey} · {summary.source})
              </span>
            )}
          </label>
          {summary?.source === 'database' && summary.hasApiKey && (
            <button
              type="button"
              onClick={() => void handleSave(true)}
              disabled={busy}
              className="text-[11px] text-red-600 hover:underline inline-flex items-center gap-1"
            >
              <Trash2 className="w-3 h-3" />
              <span>Clear Saved Key</span>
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
              showKey
                ? undefined
                : ({ WebkitTextSecurity: 'disc' } as React.CSSProperties)
            }
            value={apiKeyInput}
            onChange={(e) => setApiKeyInput(e.target.value)}
            placeholder="Paste new API key to replace (leave blank to keep existing)"
            className="atelier-input text-xs py-2 pr-10 font-mono-num"
          />
          <button
            type="button"
            onClick={() => setShowKey((v) => !v)}
            aria-label={showKey ? 'Hide API key' : 'Show API key'}
            className="absolute right-2.5 top-1/2 -translate-y-1/2 text-dp-ink-soft hover:text-dp-ink"
          >
            {showKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
          </button>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 pt-1">
        <button
          type="button"
          onClick={() => void handleSave(false)}
          disabled={busy}
          className="atelier-btn-primary px-4 py-2 text-xs inline-flex items-center gap-1.5 disabled:opacity-50"
        >
          <Save className="w-3.5 h-3.5" />
          <span>{busy ? 'Saving...' : 'Save AI Config'}</span>
        </button>
        <button
          type="button"
          onClick={() => void handleTestConnection()}
          disabled={testing}
          className="atelier-btn-secondary px-4 py-2 text-xs inline-flex items-center gap-1.5 disabled:opacity-50"
        >
          <PlugZap className="w-3.5 h-3.5 text-dp-accent-deep" />
          <span>{testing ? 'Testing...' : 'Test Connection'}</span>
        </button>
      </div>

      {statusMsg && (
        <div className="p-2.5 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 flex items-center gap-1.5">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{statusMsg}</span>
        </div>
      )}
      {errorMsg && (
        <div className="p-2.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700 break-words">
          {errorMsg}
        </div>
      )}
    </div>
  );
}
