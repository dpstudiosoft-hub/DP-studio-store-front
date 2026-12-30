import { useMemo, useState } from 'react';
import {
  Edit3,
  FolderPlus,
  Layers,
  Package,
  PackagePlus,
  Shield,
  Trash2,
} from 'lucide-react';
import { formatBDT, getTotalProductStock, type Category, type Language, type Product } from '../../lib/commerce';
import { CategoryIcon } from '../CategoryIcon';
import { AdminUploadThumb } from './AdminUploadThumb';

interface AdminCatalogBoxFlowProps {
  lang: Language;
  categories: Category[];
  products: Product[];
  catalogParentFilter: string;
  catalogSubFilter: string;
  onSelectParentFilter: (parentId: string) => void;
  onSelectSubFilter: (subId: string) => void;
  onStartNewCategory: (parentId?: string) => void;
  onStartEditCategory: (cat: Category) => void;
  onDeleteCategory: (cat: Category) => void;
  onStartNewProduct: (categoryId?: string, subcategoryId?: string) => void;
  onSelectProduct: (prod: Product) => void;
  editingProdId: string | null;
}

export function AdminCatalogBoxFlow({
  lang,
  categories,
  products,
  catalogParentFilter,
  catalogSubFilter,
  onSelectParentFilter,
  onSelectSubFilter,
  onStartNewCategory,
  onStartEditCategory,
  onDeleteCategory,
  onStartNewProduct,
  onSelectProduct,
  editingProdId,
}: AdminCatalogBoxFlowProps) {
  const [showAllScoped, setShowAllScoped] = useState(false);

  const topLevelCategories = useMemo(
    () =>
      categories
        .filter((c) => !c.parentId || c.level === 0)
        .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0)),
    [categories]
  );

  const selectedParent = useMemo(
    () =>
      catalogParentFilter && catalogParentFilter !== '__new__'
        ? topLevelCategories.find((c) => c.id === catalogParentFilter) || null
        : null,
    [topLevelCategories, catalogParentFilter]
  );

  const scopedSubcategories = useMemo(() => {
    if (!selectedParent) return [];
    return categories
      .filter((c) => c.parentId === selectedParent.id)
      .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0));
  }, [categories, selectedParent]);

  const directBucketCount = useMemo(() => {
    if (!selectedParent) return 0;
    return products.filter(
      (p) => p.categoryId === selectedParent.id && !p.subcategoryId
    ).length;
  }, [products, selectedParent]);

  const scopedProducts = useMemo(() => {
    return products.filter((p) => {
      if (catalogSubFilter === '__none__' && selectedParent) {
        return p.categoryId === selectedParent.id && !p.subcategoryId;
      }
      if (catalogSubFilter && catalogSubFilter !== '__new__') {
        return p.subcategoryId === catalogSubFilter;
      }
      if (selectedParent) {
        return p.categoryId === selectedParent.id;
      }
      return true;
    });
  }, [products, selectedParent, catalogSubFilter]);

  return (
    <div className="space-y-4">
      {/* Category Choice Grid */}
      <div className="atelier-panel dp-tactile-panel p-4 sm:p-5 space-y-3 border-dp-accent/35">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-dp-ink/10 pb-2.5">
          <div>
            <div className="text-[10px] uppercase tracking-[0.18em] font-semibold text-dp-accent-deep">
              {lang === 'bn' ? 'ক্যাটাগরি নির্বাচন' : 'Main Category Workspace'}
            </div>
            <p className="text-xs text-dp-ink-soft mt-0.5">
              {lang === 'bn'
                ? 'সাবক্যাটাগরি ও প্রোডাক্ট খুলতে একটি ক্যাটাগরি নির্বাচন করুন বা নতুন তৈরি করুন।'
                : 'Select a category box to unlock its subcategories and products, or add a new category.'}
            </p>
          </div>
          {catalogParentFilter && (
            <button
              type="button"
              onClick={() => {
                onSelectParentFilter('');
                onSelectSubFilter('');
              }}
              className="atelier-btn-secondary px-3 py-1.5 text-xs"
            >
              {lang === 'bn' ? 'সব ক্যাটাগরি' : 'Show All'}
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <button
            type="button"
            onClick={() => {
              onSelectParentFilter('__new__');
              onSelectSubFilter('');
              onStartNewCategory('');
            }}
            className={`p-3.5 rounded-xl border-2 border-dashed text-left transition-colors flex flex-col justify-between gap-2 min-h-[104px] ${
              catalogParentFilter === '__new__'
                ? 'border-dp-accent bg-dp-paper-muted text-dp-ink'
                : 'border-dp-ink/20 bg-dp-paper-muted/40 hover:border-dp-accent text-dp-ink'
            }`}
          >
            <div className="flex items-center gap-2 text-dp-accent-deep font-semibold text-xs">
              <FolderPlus className="w-4 h-4 shrink-0" />
              <span>{lang === 'bn' ? '+ নতুন ক্যাটাগরি' : '+ Add New Category'}</span>
            </div>
            <span className="text-[11px] text-dp-ink-soft">
              {lang === 'bn'
                ? 'নতুন মূল বিভাগ যোগ করতে ক্লিক করুন'
                : 'Open the inline New Category form'}
            </span>
          </button>

          {topLevelCategories.map((cat) => {
            const count = products.filter((p) => p.categoryId === cat.id).length;
            const active = selectedParent?.id === cat.id;
            return (
              <div
                key={cat.id}
                className={`rounded-xl border p-3.5 flex flex-col justify-between gap-2.5 transition-colors ${
                  active
                    ? 'border-dp-ink bg-dp-ink text-dp-on-dark'
                    : 'border-dp-ink/12 bg-white text-dp-ink hover:border-dp-accent/60'
                }`}
              >
                <button
                  type="button"
                  onClick={() => {
                    onSelectParentFilter(cat.id);
                    onSelectSubFilter('');
                  }}
                  className="text-left flex items-start gap-2.5 min-w-0"
                >
                  <AdminUploadThumb
                    url={cat.imageUrl}
                    alt={cat.nameEn}
                    objectFit="cover"
                    size="sm"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 text-xs font-semibold truncate">
                      <CategoryIcon category={cat} className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">{lang === 'bn' ? cat.nameBn : cat.nameEn}</span>
                    </div>
                    <div
                      className={`text-[11px] font-mono-num mt-0.5 ${
                        active ? 'text-dp-on-dark/75' : 'text-dp-ink-soft'
                      }`}
                    >
                      {count} {lang === 'bn' ? 'টি পণ্য' : 'products'}
                    </div>
                  </div>
                </button>

                <div
                  className={`flex items-center justify-between gap-2 pt-2 border-t text-[11px] ${
                    active ? 'border-dp-on-dark/15' : 'border-dp-ink/10'
                  }`}
                >
                  {cat.isCore ? (
                    <span
                      className={`inline-flex items-center gap-1 ${
                        active ? 'text-dp-accent-dark' : 'text-dp-accent-deep'
                      }`}
                      title={
                        lang === 'bn'
                          ? 'মূল সিগনেচার ক্যাটাগরি মুছে ফেলা যাবে না'
                          : 'Core category is protected from deletion'
                      }
                    >
                      <Shield className="w-3 h-3" />
                      <span>{lang === 'bn' ? 'সুরক্ষিত' : 'Protected'}</span>
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => onDeleteCategory(cat)}
                      className={`inline-flex items-center gap-1 hover:underline ${
                        active ? 'text-red-300' : 'text-red-600'
                      }`}
                    >
                      <Trash2 className="w-3 h-3" />
                      <span>{lang === 'bn' ? 'মুছুন' : 'Delete'}</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => onStartEditCategory(cat)}
                    className={`inline-flex items-center gap-1 font-medium hover:underline ${
                      active ? 'text-dp-accent-dark' : 'text-dp-accent-deep'
                    }`}
                  >
                    <Edit3 className="w-3 h-3" />
                    <span>{lang === 'bn' ? 'এডিট' : 'Edit'}</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Subcategory Row (unlocked only when a main category is selected) */}
      {selectedParent && (
        <div className="atelier-panel dp-tactile-panel p-4 sm:p-5 space-y-3 border-dp-accent/35">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-dp-ink/10 pb-2.5">
            <div>
              <div className="text-[10px] uppercase tracking-[0.18em] font-semibold text-dp-accent-deep flex items-center gap-1.5">
                <Layers className="w-3.5 h-3.5" />
                <span>
                  {lang === 'bn'
                    ? `${selectedParent.nameBn} · সাবক্যাটাগরি`
                    : `${selectedParent.nameEn} · Subcategories`}
                </span>
              </div>
              {selectedParent.isCore && (
                <p className="text-[11px] text-dp-ink-soft mt-0.5">
                  {lang === 'bn'
                    ? 'মূল সিগনেচার ক্যাটাগরির নাম, বিবরণ ও ছবি এডিট করা যাবে কিন্তু মুছে ফেলা যাবে না।'
                    : 'Core category name, description & photo can be edited, but core categories cannot be deleted.'}
                </p>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <button
              type="button"
              onClick={() => {
                onSelectSubFilter('__new__');
                onStartNewCategory(selectedParent.id);
              }}
              className={`p-3 rounded-xl border-2 border-dashed text-left transition-colors flex flex-col justify-between gap-1.5 ${
                catalogSubFilter === '__new__'
                  ? 'border-dp-accent bg-dp-paper-muted'
                  : 'border-dp-ink/20 bg-dp-paper-muted/40 hover:border-dp-accent'
              }`}
            >
              <div className="flex items-center gap-1.5 text-xs font-semibold text-dp-accent-deep">
                <FolderPlus className="w-3.5 h-3.5" />
                <span>{lang === 'bn' ? '+ নতুন সাবক্যাটাগরি' : '+ Add New Subcategory'}</span>
              </div>
              <span className="text-[11px] text-dp-ink-soft">
                {selectedParent.nameEn}
              </span>
            </button>

            <button
              type="button"
              onClick={() => onSelectSubFilter('__none__')}
              className={`p-3 rounded-xl border text-left transition-colors flex flex-col justify-between gap-1.5 ${
                catalogSubFilter === '__none__'
                  ? 'border-dp-ink bg-dp-ink text-dp-on-dark'
                  : 'border-dp-ink/12 bg-white text-dp-ink hover:border-dp-accent/60'
              }`}
            >
              <div className="text-xs font-semibold">
                {lang === 'bn' ? 'সরাসরি / সাধারণ পণ্য' : 'General / Direct Products'}
              </div>
              <div
                className={`text-[11px] font-mono-num ${
                  catalogSubFilter === '__none__' ? 'text-dp-on-dark/75' : 'text-dp-ink-soft'
                }`}
              >
                {directBucketCount} {lang === 'bn' ? 'টি পণ্য' : 'unassigned products'}
              </div>
            </button>

            {scopedSubcategories.map((sub) => {
              const subCount = products.filter((p) => p.subcategoryId === sub.id).length;
              const active = catalogSubFilter === sub.id;
              return (
                <div
                  key={sub.id}
                  className={`p-3 rounded-xl border flex flex-col justify-between gap-2 transition-colors ${
                    active
                      ? 'border-dp-ink bg-dp-ink text-dp-on-dark'
                      : 'border-dp-ink/12 bg-white text-dp-ink hover:border-dp-accent/60'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => onSelectSubFilter(sub.id)}
                    className="text-left flex items-start gap-2.5 min-w-0"
                  >
                    <AdminUploadThumb
                      url={sub.imageUrl}
                      alt={sub.nameEn}
                      objectFit="cover"
                      size="sm"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-semibold truncate">
                        {lang === 'bn' ? sub.nameBn : sub.nameEn}
                      </div>
                      <div
                        className={`text-[11px] font-mono-num ${
                          active ? 'text-dp-on-dark/75' : 'text-dp-ink-soft'
                        }`}
                      >
                        {subCount} {lang === 'bn' ? 'টি পণ্য' : 'products'}
                      </div>
                    </div>
                  </button>

                  <div
                    className={`flex flex-wrap items-center justify-between gap-1.5 pt-2 border-t text-[11px] ${
                      active ? 'border-dp-on-dark/15' : 'border-dp-ink/10'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => onStartEditCategory(sub)}
                      className={`inline-flex items-center gap-1 hover:underline ${
                        active ? 'text-dp-accent-dark' : 'text-dp-accent-deep'
                      }`}
                    >
                      <Edit3 className="w-3 h-3" />
                      <span>{lang === 'bn' ? 'এডিট' : 'Edit'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteCategory(sub)}
                      className={`inline-flex items-center gap-1 hover:underline ${
                        active ? 'text-red-300' : 'text-red-600'
                      }`}
                    >
                      <Trash2 className="w-3 h-3" />
                      <span>
                        {lang === 'bn'
                          ? 'সাব ও পণ্য মুছুন'
                          : 'Delete subcategory & products inside'}
                      </span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Scoped Product Choice Boxes */}
      <div className="atelier-panel dp-tactile-panel p-4 sm:p-5 space-y-3 border-dp-accent/35">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-dp-ink/10 pb-2.5">
          <div className="flex items-center gap-2 text-xs font-semibold text-dp-ink">
            <Package className="w-4 h-4 text-dp-accent-deep" />
            <span>
              {lang === 'bn'
                ? `এই স্কোপের পণ্য (${scopedProducts.length})`
                : `Scoped Products (${scopedProducts.length})`}
            </span>
          </div>
          <span className="text-[11px] text-dp-ink-soft">
            {lang === 'bn'
              ? 'এডিট করতে নিচের যেকোনো প্রোডাক্ট কার্ডে ক্লিক করুন'
              : 'Click any product card below to load it into the editor'}
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <button
            type="button"
            onClick={() =>
              onStartNewProduct(
                selectedParent?.id,
                catalogSubFilter &&
                  catalogSubFilter !== '__none__' &&
                  catalogSubFilter !== '__new__'
                  ? catalogSubFilter
                  : ''
              )
            }
            className="p-3.5 rounded-xl border-2 border-dashed border-dp-accent/50 bg-dp-paper-muted/40 hover:border-dp-accent text-left transition-colors flex flex-col justify-between gap-1.5 min-h-[90px]"
          >
            <div className="flex items-center gap-1.5 text-xs font-semibold text-dp-accent-deep">
              <PackagePlus className="w-4 h-4" />
              <span>{lang === 'bn' ? '+ এই স্কোপে নতুন পণ্য' : '+ Add New Product'}</span>
            </div>
            <span className="text-[11px] text-dp-ink-soft">
              {selectedParent ? selectedParent.nameEn : 'Global Catalog'}
            </span>
          </button>

          {(showAllScoped ? scopedProducts : scopedProducts.slice(0, 15)).map((prod) => {
            const isSelected = editingProdId === prod.id;
            return (
              <button
                key={prod.id}
                type="button"
                onClick={() => onSelectProduct(prod)}
                className={`p-3 rounded-xl border text-left flex items-center gap-2.5 transition-colors ${
                  isSelected
                    ? 'border-dp-ink bg-dp-ink text-dp-on-dark'
                    : 'border-dp-ink/12 bg-white text-dp-ink hover:border-dp-accent/60'
                }`}
              >
                <AdminUploadThumb
                  url={prod.images[0] || ''}
                  alt={prod.titleEn}
                  objectFit="cover"
                  size="sm"
                />
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-semibold truncate">
                    {lang === 'bn' ? prod.titleBn || prod.titleEn : prod.titleEn}
                  </div>
                  <div
                    className={`text-[11px] font-mono-num ${
                      isSelected ? 'text-dp-accent-dark' : 'text-dp-ink-soft'
                    }`}
                  >
                    {formatBDT(prod.priceBDT, lang)} · {getTotalProductStock(prod)} stk
                  </div>
                </div>
              </button>
            );
          })}
        </div>

        {scopedProducts.length > 15 && (
          <div className="pt-1 flex justify-end">
            <button
              type="button"
              onClick={() => setShowAllScoped((v) => !v)}
              className="text-xs font-semibold text-dp-accent-deep hover:underline"
            >
              {showAllScoped
                ? lang === 'bn'
                  ? 'কম দেখান (১৫টি)'
                  : 'Show first 15'
                : lang === 'bn'
                  ? `সব ${scopedProducts.length}টি পণ্য দেখুন`
                  : `Show all ${scopedProducts.length} products`}
            </button>
          </div>
        )}

        {scopedProducts.length === 0 && (
          <p className="text-xs text-dp-ink-soft italic pt-1">
            {lang === 'bn'
              ? 'এই সাবক্যাটাগরিতে এখনো কোনো পণ্য নেই — উপরের "+ এই স্কোপে নতুন পণ্য" বাটনে ক্লিক করে প্রথম পণ্য যোগ করুন।'
              : 'No products in this subcategory yet — click "+ Add New Product" above to create the first item.'}
          </p>
        )}
      </div>
    </div>
  );
}
