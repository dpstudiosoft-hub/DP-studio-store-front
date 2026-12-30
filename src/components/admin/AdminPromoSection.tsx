import type { ChangeEvent, Dispatch, FormEvent, SetStateAction } from 'react';
import { Tag, Trash2, Upload } from 'lucide-react';
import {
  formatBDT,
  type Category,
  type DiscountSettings,
  type Language,
  type LoyaltyProgramSettings,
  type Product,
  type PromoCode,
  type PromoPage,
  type SiteCMSConfig,
} from '../../lib/commerce';
import { toReadableErrorMessage } from '../../lib/readableError';
import { savePromoPageInSupabase } from '../../lib/supabaseService';
import { AdminCategoryDiscountsCard } from './AdminCategoryDiscountsCard';
import { AdminLoyaltySettingsCard } from './AdminLoyaltySettingsCard';
import { AdminUploadThumb } from './AdminUploadThumb';

interface AdminPromoSectionProps {
  lang: Language;
  products: Product[];
  categories?: Category[];
  cms?: SiteCMSConfig | null;
  promoCodes: PromoCode[];
  promoPages: PromoPage[];
  setPromoPages: Dispatch<SetStateAction<PromoPage[]>>;
  editingCodeId: string | null;
  codeValue: string;
  setCodeValue: (val: string) => void;
  codePercent: number;
  setCodePercent: (val: number) => void;
  codeDescBn: string;
  setCodeDescBn: (val: string) => void;
  codeDescEn: string;
  setCodeDescEn: (val: string) => void;
  codeMinOrder: number;
  setCodeMinOrder: (val: number) => void;
  codeMaxDiscount: string;
  setCodeMaxDiscount: (val: string) => void;
  codeUsageLimit: string;
  setCodeUsageLimit: (val: string) => void;
  codeExpiresAt: string;
  setCodeExpiresAt: (val: string) => void;
  codeIsActive: boolean;
  setCodeIsActive: (val: boolean) => void;
  newPromoTitleBn: string;
  setNewPromoTitleBn: (val: string) => void;
  newPromoTitleEn: string;
  setNewPromoTitleEn: (val: string) => void;
  newPromoProductId: string;
  setNewPromoProductId: (val: string) => void;
  newPromoPrice: number;
  setNewPromoPrice: (val: number) => void;
  onSavePromoCode: (e: FormEvent) => Promise<void>;
  onResetPromoCodeForm: () => void;
  onStartEditPromoCode: (pc: PromoCode) => void;
  onDeletePromoCode: (id: string) => Promise<void>;
  onCreatePromo: (e: FormEvent) => Promise<void>;
  onDeletePromo: (id: string) => Promise<void>;
  onUploadImage?: (
    file: File,
    folder: 'products' | 'categories' | 'site' | 'promos',
    onUploaded: (url: string) => void,
    compressionRole?: 'hero' | 'site' | 'products' | 'promos' | 'categories' | 'logo'
  ) => Promise<void>;
  onSaveDiscountSettings?: (next: DiscountSettings) => Promise<void>;
  onSaveLoyaltySettings?: (next: LoyaltyProgramSettings) => Promise<void>;
  onStorefrontDataChanged: () => void;
  onShowNotice: (msg: string) => void;
  onError: (msg: string) => void;
}

export function AdminPromoSection({
  lang,
  products,
  categories = [],
  cms = null,
  promoCodes,
  promoPages,
  setPromoPages,
  onSaveDiscountSettings,
  onSaveLoyaltySettings,
  editingCodeId,
  codeValue,
  setCodeValue,
  codePercent,
  setCodePercent,
  codeDescBn,
  setCodeDescBn,
  codeDescEn,
  setCodeDescEn,
  codeMinOrder,
  setCodeMinOrder,
  codeMaxDiscount,
  setCodeMaxDiscount,
  codeUsageLimit,
  setCodeUsageLimit,
  codeExpiresAt,
  setCodeExpiresAt,
  codeIsActive,
  setCodeIsActive,
  newPromoTitleBn,
  setNewPromoTitleBn,
  newPromoTitleEn,
  setNewPromoTitleEn,
  newPromoProductId,
  setNewPromoProductId,
  newPromoPrice,
  setNewPromoPrice,
  onSavePromoCode,
  onResetPromoCodeForm,
  onStartEditPromoCode,
  onDeletePromoCode,
  onCreatePromo,
  onDeletePromo,
  onUploadImage,
  onStorefrontDataChanged,
  onShowNotice,
  onError,
}: AdminPromoSectionProps) {
  return (
    <div className="space-y-5">
      {/* Promo Codes CRUD */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
        <form
          onSubmit={onSavePromoCode}
          className="xl:col-span-5 atelier-panel border-dp-accent/45 p-4 sm:p-5 space-y-3.5"
        >
          <div className="flex items-center justify-between border-b border-dp-ink/10 pb-2.5">
            <h2 className="font-display text-lg font-semibold text-dp-ink flex items-center gap-2">
              <Tag className="w-4 h-4 text-dp-accent-deep" />
              <span>{editingCodeId ? 'Edit Promo Code' : 'Create Promo Code'}</span>
            </h2>
            {editingCodeId && (
              <button
                type="button"
                onClick={onResetPromoCodeForm}
                className="text-xs text-dp-ink-soft underline"
              >
                Cancel
              </button>
            )}
          </div>

          <div className="grid grid-cols-2 gap-3">
            <input
              required
              placeholder="CODE (e.g. ELEGANCE10)"
              value={codeValue}
              onChange={(e) => setCodeValue(e.target.value.toUpperCase())}
              className="atelier-input text-xs py-2 font-mono-num uppercase"
            />
            <input
              type="number"
              required
              min={1}
              max={90}
              placeholder="Discount %"
              value={codePercent}
              onChange={(e) => setCodePercent(Number(e.target.value))}
              className="atelier-input text-xs py-2 font-mono-num"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <input
              placeholder="Description (BN)"
              value={codeDescBn}
              onChange={(e) => setCodeDescBn(e.target.value)}
              className="atelier-input text-xs py-2"
            />
            <input
              placeholder="Description (EN)"
              value={codeDescEn}
              onChange={(e) => setCodeDescEn(e.target.value)}
              className="atelier-input text-xs py-2"
            />
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-[11px] text-dp-ink-soft mb-1">Min Order (BDT)</label>
              <input
                type="number"
                min={0}
                value={codeMinOrder}
                onChange={(e) => setCodeMinOrder(Number(e.target.value))}
                className="atelier-input text-xs py-2 font-mono-num"
              />
            </div>
            <div>
              <label className="block text-[11px] text-dp-ink-soft mb-1">Max Cap (BDT)</label>
              <input
                type="number"
                min={0}
                value={codeMaxDiscount}
                onChange={(e) => setCodeMaxDiscount(e.target.value)}
                className="atelier-input text-xs py-2 font-mono-num"
              />
            </div>
            <div>
              <label className="block text-[11px] text-dp-ink-soft mb-1">Usage Limit</label>
              <input
                type="number"
                min={1}
                value={codeUsageLimit}
                onChange={(e) => setCodeUsageLimit(e.target.value)}
                className="atelier-input text-xs py-2 font-mono-num"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 items-center text-xs text-dp-ink">
            <div>
              <label className="block text-[11px] text-dp-ink-soft mb-1">Expires On</label>
              <input
                type="date"
                value={codeExpiresAt}
                onChange={(e) => setCodeExpiresAt(e.target.value)}
                className="atelier-input text-xs py-2 font-mono-num"
              />
            </div>
            <label className="flex items-center gap-2 cursor-pointer pt-4">
              <input
                type="checkbox"
                checked={codeIsActive}
                onChange={(e) => setCodeIsActive(e.target.checked)}
                className="accent-dp-accent"
              />
              <span>Active for Checkout</span>
            </label>
          </div>

          <button type="submit" className="atelier-btn-primary w-full py-2.5 text-xs">
            {editingCodeId ? 'Update Promo Code' : 'Save Promo Code'}
          </button>
        </form>

        <div className="xl:col-span-7 atelier-panel p-4 sm:p-5 space-y-3.5">
          <h2 className="font-display text-lg font-semibold text-dp-ink border-b border-dp-ink/10 pb-2.5">
            Active &amp; Archived Promo Codes ({promoCodes.length})
          </h2>
          <div className="space-y-2.5">
            {promoCodes.map((pc) => (
              <div
                key={pc.id}
                className="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-lg bg-dp-paper-muted border border-dp-ink/10 text-xs"
              >
                <div className="space-y-0.5">
                  <div className="flex items-center gap-2">
                    <span className="font-mono-num font-bold text-sm text-dp-ink">{pc.code}</span>
                    <span className="font-mono-num px-2 py-0.5 rounded bg-dp-ink text-dp-accent-dark text-[10px]">
                      {pc.discountPercent}% OFF
                    </span>
                    {!pc.isActive && (
                      <span className="text-[10px] text-red-700 font-semibold">Inactive</span>
                    )}
                  </div>
                  <div className="text-dp-ink-soft">
                    {lang === 'bn' ? pc.descriptionBn : pc.descriptionEn} · Min{' '}
                    {formatBDT(pc.minOrderBDT, lang)} · Used {pc.usedCount}
                    {pc.usageLimit ? `/${pc.usageLimit}` : ''}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onStartEditPromoCode(pc)}
                    className="atelier-btn-secondary px-3 py-1.5 text-xs"
                  >
                    Edit
                  </button>
                  <button
                    type="button"
                    onClick={() => void onDeletePromoCode(pc.id)}
                    aria-label={`Delete ${pc.code}`}
                    className="p-2 text-dp-ink-soft hover:text-red-600"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Promo Funnel Pages */}
      <form onSubmit={onCreatePromo} className="atelier-panel border-dp-accent/40 p-4 sm:p-5 space-y-3.5">
        <h2 className="font-display text-lg font-semibold text-dp-ink">
          Create New Promo Landing Funnel
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
          <input
            required
            placeholder="Campaign Title (BN)"
            value={newPromoTitleBn}
            onChange={(e) => setNewPromoTitleBn(e.target.value)}
            className="atelier-input text-xs py-2"
          />
          <input
            required
            placeholder="Campaign Title (EN)"
            value={newPromoTitleEn}
            onChange={(e) => setNewPromoTitleEn(e.target.value)}
            className="atelier-input text-xs py-2"
          />
          <select
            aria-label="Featured Promo Product"
            value={newPromoProductId}
            onChange={(e) => setNewPromoProductId(e.target.value)}
            className="atelier-input text-xs py-2"
          >
            {products.map((p) => (
              <option key={p.id} value={p.id}>
                {p.titleEn}
              </option>
            ))}
          </select>
          <div className="flex gap-2">
            <input
              type="number"
              value={newPromoPrice}
              onChange={(e) => setNewPromoPrice(Number(e.target.value))}
              placeholder="Offer Price"
              className="atelier-input w-28 text-xs py-2 font-mono-num"
            />
            <button type="submit" className="atelier-btn-primary flex-1 px-4 py-2 text-xs">
              Create Funnel
            </button>
          </div>
        </div>
      </form>

      {promoPages.map((pp) => (
        <div key={pp.id} className="atelier-panel p-4 sm:p-5 space-y-3.5">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs text-dp-ink-soft mb-1.5">Promo Title (BN)</label>
              <input
                value={pp.titleBn}
                onChange={(e) =>
                  setPromoPages((prev) =>
                    prev.map((x) => (x.id === pp.id ? { ...x, titleBn: e.target.value } : x))
                  )
                }
                className="atelier-input text-sm py-2"
              />
            </div>
            <div>
              <label className="block text-xs text-dp-ink-soft mb-1.5">Promo Title (EN)</label>
              <input
                value={pp.titleEn}
                onChange={(e) =>
                  setPromoPages((prev) =>
                    prev.map((x) => (x.id === pp.id ? { ...x, titleEn: e.target.value } : x))
                  )
                }
                className="atelier-input text-sm py-2"
              />
            </div>
            <div>
              <label className="block text-xs text-dp-ink-soft mb-1.5">Offer Price (BDT)</label>
              <input
                type="number"
                value={pp.offerPriceBDT}
                onChange={(e) =>
                  setPromoPages((prev) =>
                    prev.map((x) =>
                      x.id === pp.id ? { ...x, offerPriceBDT: Number(e.target.value) } : x
                    )
                  )
                }
                className="atelier-input text-sm py-2 font-mono-num"
              />
            </div>
          </div>
          <div className="space-y-1.5">
            <label className="block text-xs text-dp-ink-soft">
              {lang === 'bn' ? 'প্রমো হিরো ছবি (URL বা আপলোড)' : 'Promo Hero Image (URL or Upload)'}
            </label>
            <div className="flex flex-wrap items-center gap-2.5">
              <AdminUploadThumb
                url={pp.heroImageUrl}
                alt={lang === 'bn' ? 'প্রমো হিরো প্রিভিউ' : 'Promo hero preview'}
                objectFit="cover"
                size="md"
              />
              <input
                value={pp.heroImageUrl}
                onChange={(e) =>
                  setPromoPages((prev) =>
                    prev.map((x) => (x.id === pp.id ? { ...x, heroImageUrl: e.target.value } : x))
                  )
                }
                placeholder="https://.../promo-hero.webp"
                className="atelier-input text-xs py-2 font-mono-num flex-1 min-w-[200px]"
              />
              {onUploadImage && (
                <label className="atelier-btn-secondary inline-flex items-center gap-1.5 px-3 py-2 text-xs cursor-pointer shrink-0">
                  <Upload className="w-3.5 h-3.5 text-dp-accent-deep" />
                  <span>{lang === 'bn' ? 'আপলোড' : 'Upload'}</span>
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    className="hidden"
                    onChange={(e: ChangeEvent<HTMLInputElement>) => {
                      const f = e.target.files?.[0];
                      e.target.value = '';
                      if (f) {
                        void onUploadImage(
                          f,
                          'promos',
                          (url) =>
                            setPromoPages((prev) =>
                              prev.map((x) => (x.id === pp.id ? { ...x, heroImageUrl: url } : x))
                            ),
                          'promos'
                        );
                      }
                    }}
                  />
                </label>
              )}
            </div>
          </div>
          <div className="flex items-center justify-between gap-4 pt-2 border-t border-dp-ink/10">
            <label className="flex items-center gap-2 text-xs text-dp-ink cursor-pointer">
              <input
                type="checkbox"
                checked={pp.isPublished}
                onChange={(e) =>
                  setPromoPages((prev) =>
                    prev.map((x) => (x.id === pp.id ? { ...x, isPublished: e.target.checked } : x))
                  )
                }
                className="accent-dp-accent"
              />
              <span>Published</span>
            </label>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => void onDeletePromo(pp.id)}
                className="px-3.5 py-2 rounded-lg border border-red-200 text-xs text-red-700 hover:bg-red-50 transition-colors"
              >
                Delete
              </button>
              <button
                type="button"
                onClick={async () => {
                  try {
                    await savePromoPageInSupabase(pp);
                    onStorefrontDataChanged();
                    onShowNotice('Promotional landing page updated.');
                  } catch (err) {
                    onError(toReadableErrorMessage(err, 'Unable to save funnel page.'));
                  }
                }}
                className="atelier-btn-primary px-4 py-2 text-xs"
              >
                Save Funnel Page
              </button>
            </div>
          </div>
        </div>
      ))}

      {cms && onSaveDiscountSettings && (
        <AdminCategoryDiscountsCard
          lang={lang}
          categories={categories}
          cms={cms}
          onSaveDiscountSettings={onSaveDiscountSettings}
          onShowNotice={onShowNotice}
          onError={onError}
        />
      )}

      {cms && onSaveLoyaltySettings && (
        <AdminLoyaltySettingsCard
          lang={lang}
          cms={cms}
          onSaveLoyaltySettings={onSaveLoyaltySettings}
          onShowNotice={onShowNotice}
          onError={onError}
        />
      )}
    </div>
  );
}
