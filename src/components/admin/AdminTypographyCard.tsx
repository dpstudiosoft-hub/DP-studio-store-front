import { useMemo, useState, type ChangeEvent } from 'react';
import { Check, Search, Trash2, Type, Upload, X } from 'lucide-react';
import type { Language, SiteCMSConfig } from '../../lib/commerce';
import { toReadableErrorMessage } from '../../lib/readableError';
import { uploadFontToStorage, validateFontUploadFile } from '../../lib/supabaseStorage';
import {
  BUILTIN_FONT_PRESETS,
  DEFAULT_TYPOGRAPHY_ROLES,
  isSafeFontUrl,
  sanitizeFontFamilyName,
  type FontLanguageScope,
  type TypographyConfig,
  type TypographyRole,
  type TypographyRoleEntry,
} from '../../lib/typography';

interface AdminTypographyCardProps {
  lang: Language;
  cms: SiteCMSConfig;
  setCms: (next: SiteCMSConfig) => void;
  onNotice: (msg: string) => void;
  onError: (msg: string) => void;
}

interface PendingTypographyConfirm {
  role: TypographyRole;
  entry: TypographyRoleEntry;
  sourceLabel: string;
}

const SCOPE_LABELS: Record<FontLanguageScope, { en: string; bn: string }> = {
  both: { en: 'Both (বাংলা + EN)', bn: 'উভয় (বাংলা + EN)' },
  bn: { en: 'Bengali Only', bn: 'শুধু বাংলা' },
  en: { en: 'English Only', bn: 'শুধু ইংরেজি' },
};

export function AdminTypographyCard({
  lang,
  cms,
  setCms,
  onNotice,
  onError,
}: AdminTypographyCardProps) {
  const [selectedRole, setSelectedRole] = useState<TypographyRole>('heading');
  const [languageScope, setLanguageScope] = useState<FontLanguageScope>('both');
  const [searchQuery, setSearchQuery] = useState('');
  const [uploading, setUploading] = useState(false);
  const [pendingConfirm, setPendingConfirm] = useState<PendingTypographyConfirm | null>(null);

  const typographyConfig: TypographyConfig = cms.typographyConfig || {};
  const legacyTypo = cms.typography || {};

  const filteredPresets = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return BUILTIN_FONT_PRESETS.filter((preset) => {
      const scopeMatch =
        languageScope === 'both' ||
        preset.languageScope === 'both' ||
        preset.languageScope === languageScope;
      if (!scopeMatch) return false;
      if (!q) return true;
      return (
        preset.label.toLowerCase().includes(q) ||
        preset.familyName.toLowerCase().includes(q)
      );
    });
  }, [languageScope, searchQuery]);

  const activeRoleMeta =
    DEFAULT_TYPOGRAPHY_ROLES.find((r) => r.role === selectedRole) ||
    DEFAULT_TYPOGRAPHY_ROLES[1];

  const handleStagePreset = (presetId: string) => {
    const preset = BUILTIN_FONT_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    if (preset.googleCssUrl && !isSafeFontUrl(preset.googleCssUrl)) {
      onError('Invalid preset font URL.');
      return;
    }
    setPendingConfirm({
      role: selectedRole,
      entry: {
        presetId: preset.id,
        familyName: sanitizeFontFamilyName(preset.familyName),
        googleCssUrl: preset.googleCssUrl,
        languageScope,
        isCustomUpload: false,
      },
      sourceLabel: preset.label,
    });
  };

  const handleUploadCustomFont = async (file: File) => {
    const check = validateFontUploadFile(file);
    if (!check.ok) {
      onError(check.error || 'Invalid font file.');
      return;
    }
    setUploading(true);
    try {
      const stats = await uploadFontToStorage(file);
      if (!isSafeFontUrl(stats.url)) {
        throw new Error('Uploaded font URL did not pass safety checks.');
      }
      const rawBase = file.name.replace(/\.[^.]+$/, '');
      const familyName = sanitizeFontFamilyName(
        `DPUser_${selectedRole}_${rawBase.slice(0, 18)}`
      );
      setPendingConfirm({
        role: selectedRole,
        entry: {
          familyName,
          fontUrl: stats.url,
          languageScope,
          isCustomUpload: true,
        },
        sourceLabel: `${file.name} (Custom Upload)`,
      });
      onNotice(
        lang === 'bn'
          ? 'ফন্ট আপলোড হয়েছে। নিচে Confirm ক্লিক করে স্টেজ করুন।'
          : 'Font uploaded. Review the summary below and click Confirm to stage.'
      );
    } catch (err) {
      onError(toReadableErrorMessage(err, 'Font upload failed.'));
    } finally {
      setUploading(false);
    }
  };

  const handleConfirmPending = () => {
    if (!pendingConfirm) return;
    const nextConfig: TypographyConfig = {
      ...typographyConfig,
      [pendingConfirm.role]: pendingConfirm.entry,
    };
    const nextLegacy = { ...legacyTypo };
    if (pendingConfirm.role === 'heading') {
      nextLegacy.headingFontFamily = pendingConfirm.entry.familyName;
      nextLegacy.headingFontUrl = pendingConfirm.entry.fontUrl || '';
    } else if (pendingConfirm.role === 'body') {
      nextLegacy.bodyFontFamily = pendingConfirm.entry.familyName;
      nextLegacy.bodyFontUrl = pendingConfirm.entry.fontUrl || '';
    }
    setCms({
      ...cms,
      typographyConfig: nextConfig,
      typography: nextLegacy,
    });
    setPendingConfirm(null);
    onNotice(
      lang === 'bn'
        ? 'ফন্ট ড্রাফটে যুক্ত হয়েছে — লাইভ করতে Save & Publish CMS ক্লিক করুন।'
        : 'Typography staged in draft — click Save & Publish CMS to go live.'
    );
  };

  const handleResetRole = (role: TypographyRole) => {
    const nextConfig: TypographyConfig = { ...typographyConfig };
    delete nextConfig[role];
    const nextLegacy = { ...legacyTypo };
    if (role === 'heading') {
      nextLegacy.headingFontFamily = '';
      nextLegacy.headingFontUrl = '';
    } else if (role === 'body') {
      nextLegacy.bodyFontFamily = '';
      nextLegacy.bodyFontUrl = '';
    }
    setCms({
      ...cms,
      typographyConfig: nextConfig,
      typography: nextLegacy,
    });
    onNotice(
      lang === 'bn'
        ? `${role} রোল ডিফল্ট ফন্টে রিসেট করা হয়েছে।`
        : `Reset ${role} role to theme default.`
    );
  };

  return (
    <div className="space-y-4">
      {/* Overview of all 5 Roles */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
        {DEFAULT_TYPOGRAPHY_ROLES.map((item) => {
          const entry = typographyConfig[item.role];
          const legacyFam =
            item.role === 'heading'
              ? legacyTypo.headingFontFamily
              : item.role === 'body'
                ? legacyTypo.bodyFontFamily
                : '';
          const activeFamily = entry?.familyName || legacyFam || '';
          const selected = selectedRole === item.role;
          return (
            <div
              key={item.role}
              className={`rounded-xl border p-3 flex flex-col justify-between gap-2 transition-colors ${
                selected
                  ? 'border-dp-ink bg-dp-ink text-dp-on-dark'
                  : 'border-dp-ink/12 bg-dp-paper-muted/50 text-dp-ink'
              }`}
            >
              <button
                type="button"
                onClick={() => setSelectedRole(item.role)}
                className="text-left space-y-1"
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="text-xs font-semibold">
                    {lang === 'bn' ? item.labelBn : item.labelEn}
                  </span>
                  <Type
                    className={`w-3.5 h-3.5 shrink-0 ${
                      selected ? 'text-dp-accent-dark' : 'text-dp-accent-deep'
                    }`}
                  />
                </div>
                <div
                  className={`text-[11px] font-mono-num truncate ${
                    selected ? 'text-dp-on-dark/80' : 'text-dp-ink-soft'
                  }`}
                >
                  {activeFamily || (lang === 'bn' ? 'থিম ডিফল্ট' : 'Theme Default')}
                </div>
                {entry?.languageScope && (
                  <div
                    className={`text-[10px] ${
                      selected ? 'text-dp-accent-dark' : 'text-dp-accent-deep'
                    }`}
                  >
                    {lang === 'bn'
                      ? SCOPE_LABELS[entry.languageScope].bn
                      : SCOPE_LABELS[entry.languageScope].en}
                  </div>
                )}
              </button>
              {activeFamily && (
                <button
                  type="button"
                  onClick={() => handleResetRole(item.role)}
                  className={`inline-flex items-center gap-1 text-[10px] self-start hover:underline ${
                    selected ? 'text-red-300' : 'text-red-600'
                  }`}
                >
                  <Trash2 className="w-3 h-3" />
                  <span>{lang === 'bn' ? 'রিসেট' : 'Reset'}</span>
                </button>
              )}
            </div>
          );
        })}
      </div>

      {/* Role Editor Controls */}
      <div className="rounded-xl border border-dp-ink/12 bg-dp-paper-muted/40 p-4 space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-dp-ink/10 pb-2.5">
          <div>
            <div className="text-xs font-semibold text-dp-ink">
              {lang === 'bn' ? activeRoleMeta.labelBn : activeRoleMeta.labelEn}
            </div>
            <p className="text-[11px] text-dp-ink-soft">
              {lang === 'bn' ? activeRoleMeta.descBn : activeRoleMeta.descEn}
            </p>
          </div>
          <div className="flex items-center gap-1.5">
            {(['both', 'bn', 'en'] as FontLanguageScope[]).map((scope) => (
              <button
                key={scope}
                type="button"
                onClick={() => setLanguageScope(scope)}
                className={`px-2.5 py-1 rounded-md text-[11px] font-medium border transition-colors ${
                  languageScope === scope
                    ? 'bg-dp-ink border-dp-ink text-dp-accent-dark font-semibold'
                    : 'bg-white border-dp-ink/12 text-dp-ink-soft hover:text-dp-ink'
                }`}
              >
                {lang === 'bn' ? SCOPE_LABELS[scope].bn : SCOPE_LABELS[scope].en}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-center">
          <div className="md:col-span-7 relative">
            <Search className="w-3.5 h-3.5 text-dp-ink-soft absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={
                lang === 'bn' ? 'বিল্ট-ইন ফন্ট খুঁজুন...' : 'Search built-in font presets...'
              }
              className="atelier-input text-xs py-2 pl-8"
            />
          </div>
          <div className="md:col-span-5">
            <label className="atelier-btn-secondary w-full inline-flex items-center justify-center gap-2 px-3 py-2 text-xs cursor-pointer">
              <Upload className="w-3.5 h-3.5 text-dp-accent-deep" />
              <span>
                {uploading
                  ? 'Uploading...'
                  : lang === 'bn'
                    ? 'কাস্টম ফন্ট আপলোড (.woff2/.ttf ≤ 2 MB)'
                    : 'Upload Custom Font (.woff2/.woff/.ttf/.otf)'}
              </span>
              <input
                type="file"
                accept=".woff2,.woff,.ttf,.otf"
                className="hidden"
                disabled={uploading}
                onChange={(e: ChangeEvent<HTMLInputElement>) => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  if (file) void handleUploadCustomFont(file);
                }}
              />
            </label>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
          {filteredPresets.map((preset) => (
            <button
              key={preset.id}
              type="button"
              onClick={() => handleStagePreset(preset.id)}
              className="p-3 rounded-lg border border-dp-ink/12 bg-white hover:border-dp-accent text-left transition-colors space-y-1"
            >
              <div className="text-xs font-semibold text-dp-ink truncate">{preset.label}</div>
              <div className="text-[11px] text-dp-ink-soft truncate">
                {languageScope === 'bn' ? preset.previewSampleBn : preset.previewSampleEn}
              </div>
              <div className="text-[10px] font-mono-num text-dp-accent-deep uppercase">
                {SCOPE_LABELS[preset.languageScope].en}
              </div>
            </button>
          ))}
        </div>
      </div>

      {/* Explicit Staging & Confirmation Gate */}
      {pendingConfirm && (
        <div className="rounded-xl border-2 border-dp-accent bg-white p-4 space-y-3 shadow-sm">
          {pendingConfirm.entry.fontUrl && (
            <style>
              {`@font-face { font-family: '${pendingConfirm.entry.familyName}'; src: url('${pendingConfirm.entry.fontUrl}'); font-display: swap; }`}
            </style>
          )}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="text-[10px] uppercase tracking-[0.18em] text-dp-accent-deep font-semibold">
                {lang === 'bn' ? 'টাইপোগ্রাফি কনফার্মেশন' : 'Confirm Typography Staging'}
              </div>
              <div className="text-xs font-medium text-dp-ink mt-0.5">
                {`Apply "${pendingConfirm.entry.familyName}" to ${pendingConfirm.role} (${SCOPE_LABELS[pendingConfirm.entry.languageScope].en})?`}
              </div>
              <div className="text-[11px] text-dp-ink-soft font-mono-num">
                {pendingConfirm.sourceLabel}
              </div>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setPendingConfirm(null)}
                className="atelier-btn-secondary px-3 py-1.5 text-xs inline-flex items-center gap-1"
              >
                <X className="w-3.5 h-3.5" />
                <span>Cancel</span>
              </button>
              <button
                type="button"
                onClick={handleConfirmPending}
                className="atelier-btn-primary px-3.5 py-1.5 text-xs inline-flex items-center gap-1"
              >
                <Check className="w-3.5 h-3.5" />
                <span>Confirm &amp; Stage</span>
              </button>
            </div>
          </div>

          <div
            className="rounded-lg bg-dp-paper-muted p-3.5 border border-dp-ink/10 space-y-1"
            style={{ fontFamily: `'${pendingConfirm.entry.familyName}', sans-serif` }}
          >
            <div className="text-lg font-semibold text-dp-ink">
              DP Fashion — নতুন ফ্যাক্টরি কালেকশন
            </div>
            <p className="text-xs text-dp-ink-soft">
              Georgette, Swiss Lawn &amp; Combed Cotton · আনস্টিচড থ্রি-পিস · ৳ ২,৯৫০
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
