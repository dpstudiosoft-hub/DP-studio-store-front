import { useState } from 'react';
import { ArrowDown, ArrowUp, Award, Plus, Save, Trash2 } from 'lucide-react';
import type { Language, LoyaltyProgramSettings, LoyaltyTier, SiteCMSConfig } from '../../lib/commerce';
import { toReadableErrorMessage } from '../../lib/readableError';

interface AdminLoyaltySettingsCardProps {
  lang: Language;
  cms: SiteCMSConfig;
  onSaveLoyaltySettings: (next: LoyaltyProgramSettings) => Promise<void>;
  onShowNotice: (msg: string) => void;
  onError: (msg: string) => void;
}

export function AdminLoyaltySettingsCard({
  lang,
  cms,
  onSaveLoyaltySettings,
  onShowNotice,
  onError,
}: AdminLoyaltySettingsCardProps) {
  const initial = cms.loyaltySettings || { enabled: false, tiers: [] };
  const [enabled, setEnabled] = useState(Boolean(initial.enabled));
  const [tiers, setTiers] = useState<LoyaltyTier[]>(
    Array.isArray(initial.tiers) ? initial.tiers.map((t) => ({ ...t })) : []
  );
  const [saving, setSaving] = useState(false);

  const addTier = () => {
    setTiers((prev) => [
      ...prev,
      {
        id: `tier-${Date.now()}`,
        nameEn: '',
        nameBn: '',
        minSpendBDT: 0,
        discountPercent: 0,
      },
    ]);
  };

  const updateTier = (idx: number, patch: Partial<LoyaltyTier>) => {
    setTiers((prev) => prev.map((t, i) => (i === idx ? { ...t, ...patch } : t)));
  };

  const removeTier = (idx: number) => {
    setTiers((prev) => prev.filter((_, i) => i !== idx));
  };

  const moveTier = (idx: number, dir: -1 | 1) => {
    const nextIdx = idx + dir;
    if (nextIdx < 0 || nextIdx >= tiers.length) return;
    setTiers((prev) => {
      const copy = [...prev];
      const [moved] = copy.splice(idx, 1);
      copy.splice(nextIdx, 0, moved);
      return copy;
    });
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      const sanitized: LoyaltyProgramSettings = {
        enabled,
        tiers: tiers.map((t, i) => ({
          id: t.id || `tier-${i + 1}`,
          nameEn: t.nameEn.trim() || `Tier ${i + 1}`,
          nameBn: (t.nameBn || '').trim() || undefined,
          minSpendBDT: Math.max(0, Math.round(Number(t.minSpendBDT) || 0)),
          discountPercent: Math.max(0, Math.min(90, Number(t.discountPercent) || 0)),
        })),
      };
      await onSaveLoyaltySettings(sanitized);
      onShowNotice(
        lang === 'bn'
          ? 'লয়্যালটি টিয়ার নীতি সংরক্ষিত হয়েছে।'
          : 'Loyalty tier settings saved.'
      );
    } catch (err) {
      onError(toReadableErrorMessage(err, 'Unable to save loyalty tier settings.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="atelier-panel dp-tactile-panel p-4 sm:p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-dp-ink/10 pb-3">
        <div>
          <div className="text-[10px] uppercase tracking-[0.18em] text-dp-accent-deep font-sans-ui font-semibold flex items-center gap-1.5">
            <Award className="w-3.5 h-3.5" />
            <span>{lang === 'bn' ? 'কাস্টমার লয়্যালটি প্রোগ্রাম' : 'Customer Loyalty Program'}</span>
          </div>
          <h3 className="font-display text-lg font-semibold text-dp-ink">
            {lang === 'bn' ? 'লয়্যালটি টিয়ার ও ডিসকাউন্ট' : 'Loyalty Spend Tiers'}
          </h3>
        </div>

        <label className="inline-flex items-center gap-2 text-xs text-dp-ink cursor-pointer">
          <input
            type="checkbox"
            checked={enabled}
            onChange={(e) => setEnabled(e.target.checked)}
            className="accent-dp-accent"
          />
          <span>{enabled ? (lang === 'bn' ? 'চালু' : 'Enabled') : (lang === 'bn' ? 'বন্ধ' : 'Disabled')}</span>
        </label>
      </div>

      <p className="text-xs text-dp-ink-soft">
        {lang === 'bn'
          ? 'কোনো হার্ডকোডেড শতাংশ নেই—আপনার প্রয়োজন অনুযায়ী খরচ সীমা ও ০–৯০% ডিসকাউন্ট টিয়ার যোগ বা সাজান।'
          : 'Configure unlimited custom spend tiers (0–90% discount). No hardcoded percentages are enforced.'}
      </p>

      <div className="space-y-2.5">
        {tiers.length === 0 ? (
          <div className="p-3.5 rounded-lg bg-dp-paper-muted border border-dp-ink/10 text-xs text-dp-ink-soft">
            {lang === 'bn'
              ? 'এখনো কোনো লয়্যালটি টিয়ার যোগ করা হয়নি।'
              : 'No loyalty tiers configured yet. Add your first tier below.'}
          </div>
        ) : (
          tiers.map((tier, idx) => (
            <div
              key={tier.id || idx}
              className="grid grid-cols-1 md:grid-cols-12 gap-2 items-center p-3 rounded-lg bg-dp-paper-muted border border-dp-ink/12 text-xs"
            >
              <input
                value={tier.nameEn}
                onChange={(e) => updateTier(idx, { nameEn: e.target.value })}
                placeholder="Tier Name (EN)"
                className="md:col-span-3 atelier-input text-xs py-1.5"
              />
              <input
                value={tier.nameBn || ''}
                onChange={(e) => updateTier(idx, { nameBn: e.target.value })}
                placeholder="টিয়ারের নাম (BN)"
                className="md:col-span-3 atelier-input text-xs py-1.5"
              />
              <input
                type="number"
                min={0}
                value={tier.minSpendBDT}
                onChange={(e) =>
                  updateTier(idx, { minSpendBDT: Math.max(0, Number(e.target.value) || 0) })
                }
                placeholder="Min Spend BDT"
                aria-label="Minimum spend BDT"
                className="md:col-span-2 atelier-input text-xs py-1.5 font-mono-num"
              />
              <input
                type="number"
                min={0}
                max={90}
                value={tier.discountPercent}
                onChange={(e) =>
                  updateTier(idx, {
                    discountPercent: Math.max(0, Math.min(90, Number(e.target.value) || 0)),
                  })
                }
                placeholder="Discount %"
                aria-label="Discount percent"
                className="md:col-span-2 atelier-input text-xs py-1.5 font-mono-num"
              />
              <div className="md:col-span-2 flex items-center justify-end gap-1">
                <button
                  type="button"
                  disabled={idx === 0}
                  onClick={() => moveTier(idx, -1)}
                  aria-label="Move tier up"
                  className="p-1.5 rounded border border-dp-ink/15 bg-white text-dp-ink-soft hover:text-dp-ink disabled:opacity-35"
                >
                  <ArrowUp className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  disabled={idx === tiers.length - 1}
                  onClick={() => moveTier(idx, 1)}
                  aria-label="Move tier down"
                  className="p-1.5 rounded border border-dp-ink/15 bg-white text-dp-ink-soft hover:text-dp-ink disabled:opacity-35"
                >
                  <ArrowDown className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => removeTier(idx)}
                  aria-label="Remove tier"
                  className="p-1.5 text-dp-ink-soft hover:text-red-700"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ))
        )}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-dp-ink/10">
        <button
          type="button"
          onClick={addTier}
          className="atelier-btn-secondary inline-flex items-center gap-1.5 px-3.5 py-2 text-xs"
        >
          <Plus className="w-3.5 h-3.5 text-dp-accent-deep" />
          <span>{lang === 'bn' ? 'নতুন টিয়ার যোগ করুন' : 'Add Loyalty Tier'}</span>
        </button>

        <button
          type="button"
          disabled={saving}
          onClick={() => void handleSave()}
          className="atelier-btn-primary inline-flex items-center gap-1.5 px-4 py-2 text-xs disabled:opacity-50"
        >
          <Save className="w-3.5 h-3.5" />
          <span>
            {saving
              ? lang === 'bn'
                ? 'সংরক্ষণ হচ্ছে...'
                : 'Saving...'
              : lang === 'bn'
                ? 'লয়্যালটি নীতি সংরক্ষণ'
                : 'Save Loyalty Settings'}
          </span>
        </button>
      </div>
    </div>
  );
}
