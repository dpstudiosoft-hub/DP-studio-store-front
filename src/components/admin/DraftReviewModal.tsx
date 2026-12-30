import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertCircle,
  Check,
  Eye,
  Lock,
  Pencil,
  Redo2,
  RotateCcw,
  Save,
  Undo2,
  X,
} from 'lucide-react';
import {
  formatBDT,
  isColorNotApplicable,
  type Category,
  type Language,
  type Product,
  type ProductVariant,
} from '../../lib/commerce';
import { toReadableErrorMessage } from '../../lib/readableError';

export interface ActiveProductDraft {
  id: string;
  existingProductId?: string | null;
  titleEn: string;
  titleBn: string;
  subtitleEn: string;
  subtitleBn: string;
  descriptionEn: string;
  descriptionBn: string;
  categoryId: string;
  subcategoryId?: string;
  fabric: string;
  workType: string;
  color: string;
  colorNotApplicable: boolean;
  priceBDT: number;
  compareAtPriceBDT?: number;
  images: string[];
  seoTitle: string;
  seoDescription: string;
  tags: string[];
  stock: number;
  sku: string;
  variants?: ProductVariant[];
  updatedAt: string;
}

interface DraftReviewModalProps {
  open: boolean;
  lang: Language;
  draft: ActiveProductDraft | null;
  categories: Category[];
  saving: boolean;
  onCloseKeepDraft: () => void;
  onDraftChange: (next: ActiveProductDraft) => void;
  onSaveDraftProduct: (draft: ActiveProductDraft, mode: 'draft' | 'live') => Promise<Product | null>;
  onRollbackSaved?: (productId: string) => Promise<void>;
  lastSavedProduct?: Product | null;
}

function buildValidVariantSku(baseSku: string, suffix: string): string {
  const cleanBase = (baseSku || 'DP-DRAFT')
    .toUpperCase()
    .replace(/[^A-Z0-9-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
  const cleanSuffix = (suffix || 'STD')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '')
    .slice(0, 8);
  return `${cleanBase || 'DP-DRAFT'}-${cleanSuffix || 'STD'}`;
}

export function buildVariantsFromDraft(draft: ActiveProductDraft): ProductVariant[] {
  if (Array.isArray(draft.variants) && draft.variants.length > 0) {
    return draft.variants.map((v, idx) => ({
      ...v,
      sku: v.sku?.trim() || buildValidVariantSku(draft.sku, `V${idx + 1}`),
      stock: Math.max(0, Number(v.stock) || 0),
    }));
  }
  const colorLabel = draft.colorNotApplicable || isColorNotApplicable(draft.color) ? undefined : draft.color.trim();
  return [
    {
      id: `var-${Date.now()}`,
      labelEn: colorLabel ? `Unstitched · ${colorLabel}` : 'Unstitched Standard',
      labelBn: colorLabel ? `আনস্টিচড · ${colorLabel}` : 'আনস্টিচড স্ট্যান্ডার্ড',
      sku: buildValidVariantSku(draft.sku, colorLabel || 'STD'),
      stock: Math.max(0, Number(draft.stock) || 10),
      priceDeltaBDT: 0,
      color: colorLabel,
    },
  ];
}

export function DraftReviewModal({
  open,
  lang,
  draft,
  categories,
  saving,
  onCloseKeepDraft,
  onDraftChange,
  onSaveDraftProduct,
  onRollbackSaved,
  lastSavedProduct,
}: DraftReviewModalProps) {
  const [pane, setPane] = useState<'preview' | 'edit'>('edit');
  const [lockPulse, setLockPulse] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [undoStack, setUndoStack] = useState<ActiveProductDraft[]>([]);
  const [redoStack, setRedoStack] = useState<ActiveProductDraft[]>([]);

  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onCloseKeepDraft();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [open, onCloseKeepDraft]);

  const applyEdit = (patch: Partial<ActiveProductDraft>) => {
    if (!draft) return;
    setUndoStack((prev) => [...prev.slice(-19), draft]);
    setRedoStack([]);
    onDraftChange({ ...draft, ...patch, updatedAt: new Date().toISOString() });
  };

  const handleUndo = () => {
    if (!draft || undoStack.length === 0) return;
    const previous = undoStack[undoStack.length - 1];
    setUndoStack((prev) => prev.slice(0, -1));
    setRedoStack((prev) => [...prev, draft]);
    onDraftChange(previous);
  };

  const handleRedo = () => {
    if (!draft || redoStack.length === 0) return;
    const next = redoStack[redoStack.length - 1];
    setRedoStack((prev) => prev.slice(0, -1));
    setUndoStack((prev) => [...prev, draft]);
    onDraftChange(next);
  };

  const triggerLockHint = () => {
    setLockPulse(true);
    window.setTimeout(() => setLockPulse(false), 650);
  };

  const handleSave = async (mode: 'draft' | 'live') => {
    if (!draft) return;
    setErrorMsg('');
    if (!draft.titleEn.trim() && !draft.titleBn.trim()) {
      setErrorMsg(lang === 'bn' ? 'পণ্যের শিরোনাম আবশ্যক।' : 'Product title is required.');
      return;
    }
    try {
      const prepared: ActiveProductDraft = {
        ...draft,
        variants: buildVariantsFromDraft(draft),
      };
      await onSaveDraftProduct(prepared, mode);
    } catch (err) {
      setErrorMsg(toReadableErrorMessage(err, 'Failed to save product draft.'));
    }
  };

  const missingFields: string[] = [];
  if (draft) {
    if (!draft.titleEn.trim()) missingFields.push('English Title');
    if (!draft.titleBn.trim()) missingFields.push('Bangla Title');
    if (!draft.priceBDT || draft.priceBDT <= 0) missingFields.push('Price (BDT)');
    if (!draft.images || draft.images.length === 0) missingFields.push('Product Photo');
    if (!draft.colorNotApplicable && !draft.color.trim()) missingFields.push('Color or N/A');
  }

  const primaryImage = draft?.images?.[0] || '';
  const selectedCategory = categories.find((c) => c.id === draft?.categoryId);

  return (
    <AnimatePresence>
      {open && draft && (
        <motion.div
          key="draft-review-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
          onClick={triggerLockHint}
          className="fixed inset-0 z-[105] bg-black/55 backdrop-blur-md flex items-center justify-center p-3 sm:p-5"
          role="dialog"
          aria-modal="true"
          aria-label="Review Product Draft"
        >
          <motion.div
            key="draft-review-card"
            initial={{ opacity: 0, y: 18, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 12, scale: 0.98 }}
            transition={{ duration: 0.22 }}
            onClick={(e) => e.stopPropagation()}
            className={`w-full max-w-5xl max-h-[92vh] rounded-2xl bg-dp-paper border shadow-2xl flex flex-col overflow-hidden transition-colors ${
              lockPulse ? 'border-amber-500 ring-2 ring-amber-400/60' : 'border-dp-ink/20'
            }`}
          >
            {/* Header */}
            <div className="px-4 sm:px-5 py-3 border-b border-dp-ink/12 bg-dp-paper-elevated flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <Lock className={`w-4 h-4 shrink-0 ${lockPulse ? 'text-amber-600' : 'text-dp-accent-deep'}`} />
                <div className="min-w-0">
                  <h3 className="font-display text-base sm:text-lg font-semibold text-dp-ink truncate">
                    {lang === 'bn' ? 'প্রোডাক্ট ড্রাফট রিভিউ ও সেভ' : 'Review & Save Product Draft'}
                  </h3>
                  <p className="text-[11px] text-dp-ink-soft truncate">
                    {lockPulse
                      ? lang === 'bn'
                        ? 'বাইরে ক্লিক করলে বন্ধ হবে না — X বা Esc চাপলে ড্রাফট সংরক্ষিত থাকবে।'
                        : 'Modal is locked — press × or Esc to close while keeping your draft saved.'
                      : lang === 'bn'
                        ? 'এডিট করে Draft (লুকানো) বা Live হিসেবে প্রকাশ করুন।'
                        : 'Edit details, inspect real card preview, then save as Draft or Publish Live.'}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={undoStack.length === 0}
                  onClick={handleUndo}
                  title="Undo"
                  aria-label="Undo draft edit"
                  className="p-1.5 rounded-lg border border-dp-ink/15 bg-white text-dp-ink-soft hover:text-dp-ink disabled:opacity-35"
                >
                  <Undo2 className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  disabled={redoStack.length === 0}
                  onClick={handleRedo}
                  title="Redo"
                  aria-label="Redo draft edit"
                  className="p-1.5 rounded-lg border border-dp-ink/15 bg-white text-dp-ink-soft hover:text-dp-ink disabled:opacity-35"
                >
                  <Redo2 className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={onCloseKeepDraft}
                  aria-label="Close modal and retain draft"
                  className="p-1.5 rounded-lg border border-dp-ink/15 bg-white text-dp-ink hover:bg-dp-paper-muted"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Mobile Pane Switcher */}
            <div className="md:hidden grid grid-cols-2 border-b border-dp-ink/10 bg-dp-paper-muted text-xs font-medium">
              <button
                type="button"
                onClick={() => setPane('edit')}
                className={`py-2 flex items-center justify-center gap-1.5 ${
                  pane === 'edit' ? 'bg-dp-ink text-dp-accent-dark font-semibold' : 'text-dp-ink-soft'
                }`}
              >
                <Pencil className="w-3.5 h-3.5" />
                <span>{lang === 'bn' ? 'এডিট' : 'Edit'}</span>
              </button>
              <button
                type="button"
                onClick={() => setPane('preview')}
                className={`py-2 flex items-center justify-center gap-1.5 ${
                  pane === 'preview' ? 'bg-dp-ink text-dp-accent-dark font-semibold' : 'text-dp-ink-soft'
                }`}
              >
                <Eye className="w-3.5 h-3.5" />
                <span>{lang === 'bn' ? 'প্রিভিউ' : 'Preview'}</span>
              </button>
            </div>

            {/* Content */}
            <div className="flex-1 overflow-y-auto p-4 sm:p-5 grid grid-cols-1 md:grid-cols-12 gap-5">
              {/* Storefront Preview Pane */}
              <div className={`md:col-span-5 space-y-3 ${pane === 'edit' ? 'hidden md:block' : 'block'}`}>
                <div className="text-[11px] font-semibold uppercase tracking-wider text-dp-accent-deep">
                  {lang === 'bn' ? 'স্টোরফ্রন্ট প্রিভিউ' : 'Storefront Card Preview'}
                </div>
                <div className="rounded-xl border border-dp-ink/12 bg-white overflow-hidden shadow-sm">
                  <div className="aspect-[4/5] w-full bg-dp-paper-muted overflow-hidden relative">
                    {primaryImage ? (
                      <img
                        src={primaryImage}
                        alt={draft.titleEn || 'Draft preview'}
                        className="w-full h-full object-cover object-top"
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center text-xs text-dp-ink-soft px-4 text-center">
                        {lang === 'bn' ? 'কোনো ছবি যুক্ত হয়নি' : 'Attach a photo in chat or paste a URL'}
                      </div>
                    )}
                  </div>
                  <div className="p-3.5 space-y-1.5">
                    <div className="text-[10px] uppercase tracking-wider text-dp-ink-soft truncate">
                      {selectedCategory ? (lang === 'bn' ? selectedCategory.nameBn : selectedCategory.nameEn) : 'Unstitched Three-Piece'}
                    </div>
                    <div className="text-sm font-semibold text-dp-ink line-clamp-2">
                      {(lang === 'bn' ? draft.titleBn : draft.titleEn) || draft.titleEn || draft.titleBn || 'Untitled Product'}
                    </div>
                    <div className="text-xs text-dp-ink-soft truncate">
                      {(lang === 'bn' ? draft.subtitleBn : draft.subtitleEn) || draft.fabric || '—'}
                    </div>
                    <div className="pt-1 flex items-center gap-2 font-mono-num">
                      <span className="text-sm font-bold text-dp-ink">
                        {formatBDT(draft.priceBDT || 0, lang)}
                      </span>
                      {draft.compareAtPriceBDT && draft.compareAtPriceBDT > draft.priceBDT && (
                        <span className="text-xs text-dp-ink-soft line-through">
                          {formatBDT(draft.compareAtPriceBDT, lang)}
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                {missingFields.length > 0 && (
                  <div className="p-3 rounded-lg bg-amber-50 border border-amber-300 text-xs text-amber-900 space-y-1">
                    <div className="font-semibold flex items-center gap-1.5">
                      <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                      <span>{lang === 'bn' ? 'অসম্পূর্ণ তথ্য' : 'Missing Fields Checklist'}</span>
                    </div>
                    <div className="text-[11px]">{missingFields.join(' · ')}</div>
                  </div>
                )}
              </div>

              {/* Editable Form Pane */}
              <div className={`md:col-span-7 space-y-3 text-xs ${pane === 'preview' ? 'hidden md:block' : 'block'}`}>
                {errorMsg && (
                  <div className="p-2.5 rounded-lg bg-red-50 border border-red-200 text-red-700">
                    {errorMsg}
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[11px] text-dp-ink-soft mb-1">Title (EN)</label>
                    <input
                      value={draft.titleEn}
                      onChange={(e) => applyEdit({ titleEn: e.target.value })}
                      className="atelier-input text-xs py-1.5"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-dp-ink-soft mb-1">Title (BN)</label>
                    <input
                      value={draft.titleBn}
                      onChange={(e) => applyEdit({ titleBn: e.target.value })}
                      className="atelier-input text-xs py-1.5"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-dp-ink-soft mb-1">Price (BDT)</label>
                    <input
                      type="number"
                      min={1}
                      value={draft.priceBDT}
                      onChange={(e) => applyEdit({ priceBDT: Math.max(0, Number(e.target.value) || 0) })}
                      className="atelier-input text-xs py-1.5 font-mono-num"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-dp-ink-soft mb-1">Compare Price (BDT)</label>
                    <input
                      type="number"
                      min={0}
                      value={draft.compareAtPriceBDT || ''}
                      onChange={(e) =>
                        applyEdit({
                          compareAtPriceBDT: e.target.value ? Number(e.target.value) : undefined,
                        })
                      }
                      className="atelier-input text-xs py-1.5 font-mono-num"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-dp-ink-soft mb-1">SKU</label>
                    <input
                      value={draft.sku}
                      onChange={(e) => applyEdit({ sku: e.target.value })}
                      className="atelier-input text-xs py-1.5 font-mono-num"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-dp-ink-soft mb-1">Initial Stock</label>
                    <input
                      type="number"
                      min={0}
                      value={draft.stock}
                      onChange={(e) => applyEdit({ stock: Math.max(0, Number(e.target.value) || 0) })}
                      className="atelier-input text-xs py-1.5 font-mono-num"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[11px] text-dp-ink-soft mb-1">Color Name</label>
                    <input
                      value={draft.color}
                      disabled={draft.colorNotApplicable}
                      onChange={(e) => applyEdit({ color: e.target.value })}
                      placeholder="e.g. Emerald Green"
                      className="atelier-input text-xs py-1.5 disabled:opacity-50"
                    />
                  </div>
                  <div className="flex items-end pb-1.5">
                    <label className="inline-flex items-center gap-2 cursor-pointer text-xs text-dp-ink">
                      <input
                        type="checkbox"
                        checked={draft.colorNotApplicable}
                        onChange={(e) => applyEdit({ colorNotApplicable: e.target.checked })}
                        className="accent-dp-accent"
                      />
                      <span>N/A (No specific color)</span>
                    </label>
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] text-dp-ink-soft mb-1">Category</label>
                  <select
                    value={draft.categoryId}
                    onChange={(e) => applyEdit({ categoryId: e.target.value })}
                    className="atelier-input text-xs py-1.5"
                  >
                    {categories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.nameEn}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] text-dp-ink-soft mb-1">Description (EN)</label>
                  <textarea
                    rows={2}
                    value={draft.descriptionEn}
                    onChange={(e) => applyEdit({ descriptionEn: e.target.value })}
                    className="atelier-input text-xs py-1.5"
                  />
                </div>

                <div>
                  <label className="block text-[11px] text-dp-ink-soft mb-1">Description (BN)</label>
                  <textarea
                    rows={2}
                    value={draft.descriptionBn}
                    onChange={(e) => applyEdit({ descriptionBn: e.target.value })}
                    className="atelier-input text-xs py-1.5"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[11px] text-dp-ink-soft mb-1">SEO Title</label>
                    <input
                      value={draft.seoTitle}
                      onChange={(e) => applyEdit({ seoTitle: e.target.value })}
                      className="atelier-input text-xs py-1.5"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-dp-ink-soft mb-1">SEO Tags (comma-separated)</label>
                    <input
                      value={(draft.tags || []).join(', ')}
                      onChange={(e) =>
                        applyEdit({
                          tags: e.target.value
                            .split(',')
                            .map((s) => s.trim())
                            .filter(Boolean),
                        })
                      }
                      className="atelier-input text-xs py-1.5"
                    />
                  </div>
                </div>
              </div>
            </div>

            {/* Footer */}
            <div className="px-4 sm:px-5 py-3 border-t border-dp-ink/12 bg-dp-paper-elevated flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                {lastSavedProduct && onRollbackSaved && (
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => void onRollbackSaved(lastSavedProduct.id)}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-red-200 text-xs text-red-700 hover:bg-red-50"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>{lang === 'bn' ? 'রোলব্যাক' : 'Undo Last Save'}</span>
                  </button>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={saving}
                  onClick={onCloseKeepDraft}
                  className="atelier-btn-secondary px-3.5 py-2 text-xs"
                >
                  {lang === 'bn' ? 'ড্রাফট রেখে বন্ধ করুন' : 'Keep Draft & Close'}
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void handleSave('draft')}
                  className="atelier-btn-secondary inline-flex items-center gap-1.5 px-3.5 py-2 text-xs"
                >
                  <Save className="w-3.5 h-3.5 text-dp-accent-deep" />
                  <span>{saving ? 'Saving...' : lang === 'bn' ? 'ড্রাফট হিসেবে সেভ (লুকানো)' : 'Save as Draft (Hidden)'}</span>
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void handleSave('live')}
                  className="atelier-btn-primary inline-flex items-center gap-1.5 px-4 py-2 text-xs"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>{saving ? 'Publishing...' : lang === 'bn' ? 'লাইভ প্রকাশ করুন' : 'Publish Live'}</span>
                </button>
              </div>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
