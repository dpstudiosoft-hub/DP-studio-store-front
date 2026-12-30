import { useState, type ChangeEvent } from 'react';
import { Check, Type, Upload, X } from 'lucide-react';
import type { Language, SiteCMSConfig } from '../../lib/commerce';
import { toReadableErrorMessage } from '../../lib/readableError';
import { uploadMediaWithStats, validateFontUploadFile } from '../../lib/supabaseStorage';

interface AdminFontImporterCardProps {
  lang: Language;
  cms: SiteCMSConfig;
  setCms: (next: SiteCMSConfig) => void;
  onNotice: (msg: string) => void;
  onError: (msg: string) => void;
}

interface PendingFontPreview {
  target: 'heading' | 'body';
  url: string;
  familyName: string;
  fileName: string;
}

function formatKb(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

export function AdminFontImporterCard({
  lang,
  cms,
  setCms,
  onNotice,
  onError,
}: AdminFontImporterCardProps) {
  const [uploading, setUploading] = useState<'heading' | 'body' | null>(null);
  const [pending, setPending] = useState<PendingFontPreview | null>(null);

  const typo = cms.typography || {};

  const handleUploadFont = async (file: File, target: 'heading' | 'body') => {
    const check = validateFontUploadFile(file);
    if (!check.ok) {
      onError(check.error || 'Invalid font file.');
      return;
    }
    setUploading(target);
    try {
      const stats = await uploadMediaWithStats(file, 'fonts', { skipCompression: true });
      const cleanName = file.name.replace(/\.[^.]+$/, '').replace(/[^a-zA-Z0-9_-]/g, '');
      const familyName = `DPUser${target === 'heading' ? 'Display' : 'Body'}_${cleanName.slice(0, 18) || 'Font'}_${Date.now().toString(36)}`;
      setPending({
        target,
        url: stats.url,
        familyName,
        fileName: `${file.name} (${formatKb(stats.uploadedBytes)})`,
      });
      onNotice(
        lang === 'bn'
          ? 'ফন্ট আপলোড হয়েছে। প্রিভিউ দেখে Confirm বা Cancel করুন।'
          : 'Font uploaded. Review the live preview below and click Confirm or Cancel.'
      );
    } catch (err) {
      onError(toReadableErrorMessage(err, 'Font upload failed.'));
    } finally {
      setUploading(null);
    }
  };

  const confirmPendingFont = () => {
    if (!pending) return;
    if (pending.target === 'heading') {
      setCms({
        ...cms,
        typography: {
          ...typo,
          headingFontUrl: pending.url,
          headingFontFamily: pending.familyName,
        },
      });
    } else {
      setCms({
        ...cms,
        typography: {
          ...typo,
          bodyFontUrl: pending.url,
          bodyFontFamily: pending.familyName,
        },
      });
    }
    setPending(null);
    onNotice(
      lang === 'bn'
        ? 'কাস্টম ফন্ট নির্বাচিত হয়েছে — প্রকাশ করতে "Publish & Save Snapshot" ক্লিক করুন।'
        : 'Custom font applied to draft — click "Publish & Save Snapshot" to go live.'
    );
  };

  const clearFont = (target: 'heading' | 'body') => {
    if (target === 'heading') {
      setCms({
        ...cms,
        typography: { ...typo, headingFontUrl: '', headingFontFamily: '' },
      });
    } else {
      setCms({
        ...cms,
        typography: { ...typo, bodyFontUrl: '', bodyFontFamily: '' },
      });
    }
  };

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {(['heading', 'body'] as const).map((target) => {
          const activeUrl = target === 'heading' ? typo.headingFontUrl : typo.bodyFontUrl;
          const activeFam = target === 'heading' ? typo.headingFontFamily : typo.bodyFontFamily;
          return (
            <div
              key={target}
              className="rounded-xl border border-dp-ink/12 bg-dp-paper-muted/50 p-4 space-y-3"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-semibold text-dp-ink">
                  <Type className="w-4 h-4 text-dp-accent-deep" />
                  <span>
                    {target === 'heading'
                      ? lang === 'bn'
                        ? 'হেডিং ফন্ট (Display)'
                        : 'Heading Font (Display)'
                      : lang === 'bn'
                        ? 'বডি ফন্ট (UI / Copy)'
                        : 'Body Font (UI / Copy)'}
                  </span>
                </div>
                {activeUrl && (
                  <button
                    type="button"
                    onClick={() => clearFont(target)}
                    className="text-[11px] text-red-600 hover:underline"
                  >
                    Reset Default
                  </button>
                )}
              </div>

              <div className="text-[11px] text-dp-ink-soft">
                Accepted: <code className="font-mono-num">.woff2</code>,{' '}
                <code className="font-mono-num">.woff</code>,{' '}
                <code className="font-mono-num">.ttf</code>,{' '}
                <code className="font-mono-num">.otf</code> (max 2 MB)
              </div>

              {activeFam && (
                <div className="text-[11px] font-mono-num px-2.5 py-1.5 rounded bg-white border border-dp-ink/10 text-dp-accent-deep truncate">
                  Active: {activeFam}
                </div>
              )}

              <label className="atelier-btn-secondary w-full inline-flex items-center justify-center gap-2 px-3 py-2 text-xs cursor-pointer">
                <Upload className="w-3.5 h-3.5 text-dp-accent-deep" />
                <span>
                  {uploading === target
                    ? 'Uploading...'
                    : lang === 'bn'
                      ? 'ফন্ট ফাইল আপলোড করুন'
                      : 'Upload Font File (≤ 2 MB)'}
                </span>
                <input
                  type="file"
                  accept=".woff2,.woff,.ttf,.otf"
                  className="hidden"
                  disabled={uploading !== null}
                  onChange={(e: ChangeEvent<HTMLInputElement>) => {
                    const f = e.target.files?.[0];
                    e.target.value = '';
                    if (f) void handleUploadFont(f, target);
                  }}
                />
              </label>
            </div>
          );
        })}
      </div>

      {/* Mandatory Confirm / Cancel Preview Step */}
      {pending && (
        <div className="rounded-xl border-2 border-dp-accent bg-white p-4 space-y-3 shadow-sm">
          <style>
            {`@font-face { font-family: '${pending.familyName}'; src: url('${pending.url}'); font-display: swap; }`}
          </style>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="text-[10px] uppercase tracking-[0.18em] text-dp-accent-deep font-semibold">
                {lang === 'bn' ? 'প্রিভিউ নিশ্চিত করুন' : 'Mandatory Font Preview Step'}
              </div>
              <div className="text-xs text-dp-ink-soft font-mono-num">
                {pending.fileName} → {pending.target === 'heading' ? 'Heading Font' : 'Body Font'}
              </div>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setPending(null)}
                className="atelier-btn-secondary px-3 py-1.5 text-xs inline-flex items-center gap-1"
              >
                <X className="w-3.5 h-3.5" />
                <span>Cancel</span>
              </button>
              <button
                type="button"
                onClick={confirmPendingFont}
                className="atelier-btn-primary px-3.5 py-1.5 text-xs inline-flex items-center gap-1"
              >
                <Check className="w-3.5 h-3.5" />
                <span>Confirm &amp; Apply</span>
              </button>
            </div>
          </div>
          <div
            className="rounded-lg bg-dp-paper-muted p-4 border border-dp-ink/10 space-y-1"
            style={{ fontFamily: `'${pending.familyName}', sans-serif` }}
          >
            <div className="text-2xl font-semibold text-dp-ink">
              DP Fashion — নতুন ফ্যাক্টরি কালেকশন
            </div>
            <p className="text-sm text-dp-ink-soft">
              Georgette, Swiss Lawn &amp; Combed Cotton · আনস্টিচড থ্রি-পিস · ৳ ২,৯৫০
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
