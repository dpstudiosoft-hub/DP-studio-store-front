import { useState } from 'react';
import { Percent, Plus, Save, Trash2 } from 'lucide-react';
import type {
  Category,
  DiscountRule,
  DiscountSettings,
  DiscountStackingMode,
  Language,
  SiteCMSConfig,
} from '../../lib/commerce';
import { toReadableErrorMessage } from '../../lib/readableError';

interface AdminCategoryDiscountsCardProps {
  lang: Language;
  categories: Category[];
  cms: SiteCMSConfig;
  onSaveDiscountSettings: (next: DiscountSettings) => Promise<void>;
  onShowNotice: (msg: string) => void;
  onError: (msg: string) => void;
}

const DEFAULT_DISCOUNT_SETTINGS: DiscountSettings = {
  enabled: true,
  stackingMode: 'best_only',
  maxTotalDiscountBDT: 0,
  applyCategoryToOfferItems: false,
  allowPromoOnOfferItems: true,
  rules: [],
};

const STACKING_OPTIONS: Array<{
  id: DiscountStackingMode;
  labelEn: string;
  labelBn: string;
}> = [
  { id: 'best_only', labelEn: 'Best Only (Higher Discount)', labelBn: 'সেরা ডিসকাউন্ট (Best Only)' },
  { id: 'stack', labelEn: 'Stack (Category + Promo)', labelBn: 'একসাথে যোগ (Stack)' },
  { id: 'category_only', labelEn: 'Category Discount Only', labelBn: 'শুধু ক্যাটাগরি ডিসকাউন্ট' },
  { id: 'promo_only', labelEn: 'Promo Code Only', labelBn: 'শুধু প্রোমো কোড' },
];

export function AdminCategoryDiscountsCard({
  lang,
  categories,
  cms,
  onSaveDiscountSettings,
  onShowNotice,
  onError,
}: AdminCategoryDiscountsCardProps) {
  const initial = cms.discountSettings || DEFAULT_DISCOUNT_SETTINGS;
  const [draft, setDraft] = useState<DiscountSettings>({
    enabled: initial.enabled !== false,
    stackingMode: initial.stackingMode || 'best_only',
    maxTotalDiscountBDT: Number(initial.maxTotalDiscountBDT) || 0,
    applyCategoryToOfferItems: Boolean(initial.applyCategoryToOfferItems),
    allowPromoOnOfferItems: initial.allowPromoOnOfferItems !== false,
    rules: Array.isArray(initial.rules) ? initial.rules.map((r) => ({ ...r })) : [],
  });
  const [saving, setSaving] = useState(false);

  const rootCategories = categories.filter((c) => !c.parentId);
  const subCategories = categories.filter((c) => Boolean(c.parentId));

  const addRule = () => {
    const defaultCatId = rootCategories[0]?.id || categories[0]?.id || '';
    const newRule: DiscountRule = {
      id: `disc-${Date.now()}`,
      categoryId: defaultCatId,
      subcategoryId: null,
      labelEn: 'Category Offer',
      labelBn: 'ক্যাটাগরি অফার',
      type: 'percent',
      value: 10,
      maxDiscountBDT: 0,
      isActive: true,
    };
    setDraft((prev) => ({ ...prev, rules: [...prev.rules, newRule] }));
  };

  const updateRule = (ruleId: string, patch: Partial<DiscountRule>) => {
    setDraft((prev) => ({
      ...prev,
      rules: prev.rules.map((r) => (r.id === ruleId ? { ...r, ...patch } : r)),
    }));
  };

  const removeRule = (ruleId: string) => {
    setDraft((prev) => ({
      ...prev,
      rules: prev.rules.filter((r) => r.id !== ruleId),
    }));
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      const sanitized: DiscountSettings = {
        ...draft,
        maxTotalDiscountBDT: Math.max(0, Math.round(Number(draft.maxTotalDiscountBDT) || 0)),
        rules: draft.rules.map((r) => ({
          ...r,
          value:
            r.type === 'percent'
              ? Math.max(0, Math.min(90, Number(r.value) || 0))
              : Math.max(0, Math.round(Number(r.value) || 0)),
          maxDiscountBDT: Math.max(0, Math.round(Number(r.maxDiscountBDT) || 0)),
        })),
      };
      await onSaveDiscountSettings(sanitized);
      onShowNotice(
        lang === 'bn'
          ? 'ক্যাটাগরি ডিসকাউন্ট ও স্ট্যাকিং নীতি সংরক্ষিত হয়েছে।'
          : 'Category discounts & stacking settings saved.'
      );
    } catch (err) {
      onError(toReadableErrorMessage(err, 'Unable to save category discount settings.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="atelier-panel dp-tactile-panel p-4 sm:p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-dp-ink/10 pb-3">
        <div>
          <div className="text-[10px] uppercase tracking-[0.18em] text-dp-accent-deep font-sans-ui font-semibold flex items-center gap-1.5">
            <Percent className="w-3.5 h-3.5" />
            <span>{lang === 'bn' ? 'ক্যাটাগরি ডিসকাউন্ট রুলস' : 'Category & Stacking Rules'}</span>
          </div>
          <h3 className="font-display text-lg font-semibold text-dp-ink">
            {lang === 'bn' ? 'স্বয়ংক্রিয় ক্যাটাগরি ডিসকাউন্ট' : 'Automatic Category Discounts'}
          </h3>
        </div>

        <label className="inline-flex items-center gap-2 text-xs text-dp-ink cursor-pointer">
          <input
            type="checkbox"
            checked={draft.enabled !== false}
            onChange={(e) => setDraft((prev) => ({ ...prev, enabled: e.target.checked }))}
            className="accent-dp-accent"
          />
          <span>
            {draft.enabled !== false
              ? lang === 'bn'
                ? 'চালু'
                : 'Enabled'
              : lang === 'bn'
                ? 'বন্ধ'
                : 'Disabled'}
          </span>
        </label>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
        <div>
          <label className="block text-[11px] text-dp-ink-soft mb-1">
            {lang === 'bn' ? 'ডিসকাউন্ট স্ট্যাকিং মোড' : 'Stacking Mode'}
          </label>
          <select
            value={draft.stackingMode}
            onChange={(e) =>
              setDraft((prev) => ({
                ...prev,
                stackingMode: e.target.value as DiscountStackingMode,
              }))
            }
            className="atelier-input text-xs py-2"
          >
            {STACKING_OPTIONS.map((opt) => (
              <option key={opt.id} value={opt.id}>
                {lang === 'bn' ? opt.labelBn : opt.labelEn}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-[11px] text-dp-ink-soft mb-1">
            {lang === 'bn'
              ? 'সর্বোচ্চ মোট ডিসকাউন্ট (BDT, ০ = আনক্যাপড)'
              : 'Max Total Discount Cap (BDT, 0 = uncapped)'}
          </label>
          <input
            type="number"
            min={0}
            value={draft.maxTotalDiscountBDT}
            onChange={(e) =>
              setDraft((prev) => ({
                ...prev,
                maxTotalDiscountBDT: Math.max(0, Number(e.target.value) || 0),
              }))
            }
            className="atelier-input text-xs py-2 font-mono-num"
          />
        </div>
      </div>

      <div className="flex flex-wrap gap-5 text-xs text-dp-ink">
        <label className="inline-flex items-center gap-2 cursor-pointer">
          <input
            type="checkbox"
            checked={Boolean(draft.applyCategoryToOfferItems)}
            onChange={(e) =>
              setDraft((prev) => ({ ...prev, applyCategoryToOfferItems: e.target.checked }))
            }
            className="accent-dp-accent"
          />
          <span>
            {lang === 'bn'
              ? 'অফার পণ্যেও ক্যাটাগরি ডিসকাউন্ট প্রয়োগ করুন'
              : 'Apply category discounts to offer items'}
          </span>
        </label>

        <label className="inline-flex items-center gap-2 cursor-pointer">
          <input
            type="checkbox"
            checked={draft.allowPromoOnOfferItems !== false}
            onChange={(e) =>
              setDraft((prev) => ({ ...prev, allowPromoOnOfferItems: e.target.checked }))
            }
            className="accent-dp-accent"
          />
          <span>
            {lang === 'bn'
              ? 'অফার পণ্যে প্রোমো কোড ব্যবহারের অনুমতি দিন'
              : 'Allow promo codes on offer items'}
          </span>
        </label>
      </div>

      {/* Category Discount Rules List */}
      <div className="space-y-3">
        {draft.rules.length === 0 ? (
          <div className="p-3.5 rounded-lg bg-dp-paper-muted border border-dp-ink/10 text-xs text-dp-ink-soft">
            {lang === 'bn'
              ? 'এখনো কোনো ক্যাটাগরি ডিসকাউন্ট রুল যোগ করা হয়নি।'
              : 'No category discount rules added yet.'}
          </div>
        ) : (
          draft.rules.map((rule) => (
            <div
              key={rule.id}
              className="p-3.5 rounded-lg bg-dp-paper-muted border border-dp-ink/12 space-y-3 text-xs"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2 flex-1">
                  <input
                    value={rule.labelEn || ''}
                    onChange={(e) => updateRule(rule.id, { labelEn: e.target.value })}
                    placeholder="Rule Label EN"
                    className="atelier-input text-xs py-1.5 w-44"
                  />
                  <input
                    value={rule.labelBn || ''}
                    onChange={(e) => updateRule(rule.id, { labelBn: e.target.value })}
                    placeholder="রুলের নাম (BN)"
                    className="atelier-input text-xs py-1.5 w-44"
                  />
                </div>
                <div className="flex items-center gap-2">
                  <label className="inline-flex items-center gap-1.5 text-[11px] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={rule.isActive}
                      onChange={(e) => updateRule(rule.id, { isActive: e.target.checked })}
                      className="accent-dp-accent"
                    />
                    <span>{lang === 'bn' ? 'সক্রিয়' : 'Active'}</span>
                  </label>
                  <button
                    type="button"
                    onClick={() => removeRule(rule.id)}
                    aria-label="Remove discount rule"
                    className="p-1.5 text-dp-ink-soft hover:text-red-700"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                <div>
                  <label className="block text-[10px] text-dp-ink-soft mb-1">
                    {lang === 'bn' ? 'ক্যাটাগরি' : 'Category'}
                  </label>
                  <select
                    value={rule.categoryId}
                    onChange={(e) =>
                      updateRule(rule.id, { categoryId: e.target.value, subcategoryId: null })
                    }
                    className="atelier-input text-xs py-1.5"
                  >
                    {(rootCategories.length ? rootCategories : categories).map((cat) => (
                      <option key={cat.id} value={cat.id}>
                        {lang === 'bn' ? cat.nameBn : cat.nameEn}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[10px] text-dp-ink-soft mb-1">
                    {lang === 'bn' ? 'সাবক্যাটাগরি (ঐচ্ছিক)' : 'Subcategory (Optional)'}
                  </label>
                  <select
                    value={rule.subcategoryId || ''}
                    onChange={(e) =>
                      updateRule(rule.id, { subcategoryId: e.target.value || null })
                    }
                    className="atelier-input text-xs py-1.5"
                  >
                    <option value="">{lang === 'bn' ? 'সব সাবক্যাটাগরি' : 'All Subcategories'}</option>
                    {subCategories
                      .filter((s) => !rule.categoryId || s.parentId === rule.categoryId)
                      .map((sub) => (
                        <option key={sub.id} value={sub.id}>
                          {lang === 'bn' ? sub.nameBn : sub.nameEn}
                        </option>
                      ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[10px] text-dp-ink-soft mb-1">
                    {lang === 'bn' ? 'ডিসকাউন্ট ধরন ও মান' : 'Discount Type & Value'}
                  </label>
                  <div className="flex gap-1.5">
                    <select
                      aria-label="Discount type"
                      value={rule.type}
                      onChange={(e) =>
                        updateRule(rule.id, { type: e.target.value as 'percent' | 'fixed' })
                      }
                      className="atelier-input text-xs py-1.5 w-20"
                    >
                      <option value="percent">%</option>
                      <option value="fixed">BDT</option>
                    </select>
                    <input
                      type="number"
                      min={0}
                      max={rule.type === 'percent' ? 90 : undefined}
                      value={rule.value}
                      onChange={(e) =>
                        updateRule(rule.id, {
                          value:
                            rule.type === 'percent'
                              ? Math.max(0, Math.min(90, Number(e.target.value) || 0))
                              : Math.max(0, Number(e.target.value) || 0),
                        })
                      }
                      className="atelier-input text-xs py-1.5 font-mono-num flex-1"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-[10px] text-dp-ink-soft mb-1">
                    {lang === 'bn' ? 'রুল ক্যাপ (BDT, ০ = আনক্যাপড)' : 'Rule Cap (BDT, 0 = uncapped)'}
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={rule.maxDiscountBDT || 0}
                    onChange={(e) =>
                      updateRule(rule.id, {
                        maxDiscountBDT: Math.max(0, Number(e.target.value) || 0),
                      })
                    }
                    className="atelier-input text-xs py-1.5 font-mono-num"
                  />
                </div>
              </div>
            </div>
          ))
        )}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-dp-ink/10">
        <button
          type="button"
          onClick={addRule}
          className="atelier-btn-secondary inline-flex items-center gap-1.5 px-3.5 py-2 text-xs"
        >
          <Plus className="w-3.5 h-3.5 text-dp-accent-deep" />
          <span>{lang === 'bn' ? 'নতুন রুল যোগ করুন' : 'Add Discount Rule'}</span>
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
                ? 'ডিসকাউন্ট নীতি সংরক্ষণ'
                : 'Save Discount Settings'}
          </span>
        </button>
      </div>
    </div>
  );
}
