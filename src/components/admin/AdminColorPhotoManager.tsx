import { useState, type ChangeEvent } from 'react';
import { Check, Pencil, Trash2, Upload, X } from 'lucide-react';
import {
  isColorNotApplicable,
  type Language,
  type ProductColorOption,
  type ProductVariant,
} from '../../lib/commerce';
import { AdminUploadThumb } from './AdminUploadThumb';

interface AdminColorPhotoManagerProps {
  lang: Language;
  images: string[];
  colorOptions: ProductColorOption[];
  variants: ProductVariant[];
  onImagesChange: (nextImages: string[]) => void;
  onColorOptionsChange: (nextOptions: ProductColorOption[]) => void;
  onVariantsChange: (nextVariants: ProductVariant[]) => void;
  onUploadImage: (
    file: File,
    folder: 'products' | 'categories' | 'site' | 'promos',
    onUploaded: (url: string) => void,
    compressionRole?: 'hero' | 'site' | 'products' | 'promos' | 'categories' | 'logo'
  ) => Promise<void>;
  onError?: (msg: string) => void;
  onNotify?: (msg: string) => void;
}

function findLinkedColorForImage(url: string, options: ProductColorOption[]): string {
  for (const opt of options) {
    if (Array.isArray(opt.images) && opt.images.includes(url)) {
      return opt.name;
    }
  }
  return '';
}

function upsertImageColorLink(
  options: ProductColorOption[],
  url: string,
  nextColorRaw: string
): ProductColorOption[] {
  const cleaned = nextColorRaw.trim();
  const stripped = options
    .map((opt) => ({
      ...opt,
      images: (opt.images || []).filter((img) => img !== url),
    }))
    .filter((opt) => (opt.images && opt.images.length > 0) || !isColorNotApplicable(opt.name));

  if (!cleaned || isColorNotApplicable(cleaned)) {
    return stripped;
  }

  const lower = cleaned.toLowerCase();
  const idx = stripped.findIndex((o) => o.name.trim().toLowerCase() === lower);
  if (idx >= 0) {
    const existing = stripped[idx];
    const nextImgs = Array.from(new Set([...(existing.images || []), url]));
    return stripped.map((o, i) => (i === idx ? { ...o, images: nextImgs } : o));
  }
  return [...stripped, { name: cleaned, images: [url] }];
}

export function AdminColorPhotoManager({
  lang,
  images,
  colorOptions,
  variants,
  onImagesChange,
  onColorOptionsChange,
  onVariantsChange,
  onUploadImage,
  onError,
  onNotify,
}: AdminColorPhotoManagerProps) {
  const [newImageUrl, setNewImageUrl] = useState('');
  const [targetColor, setTargetColor] = useState('');
  const [isNotApplicable, setIsNotApplicable] = useState(false);
  const [validationError, setValidationError] = useState('');

  // Inline Edit Color state
  const [editingIdx, setEditingIdx] = useState<number | null>(null);
  const [editColorDraft, setEditColorDraft] = useState('');
  const [editNaDraft, setEditNaDraft] = useState(false);

  const resolvedColorLabel = isNotApplicable ? 'N/A' : targetColor.trim();
  const canAddPhoto = isNotApplicable || targetColor.trim().length > 0;

  const ensureColorReady = (): string | null => {
    if (!canAddPhoto) {
      const msg =
        lang === 'bn'
          ? 'ছবি যোগ করার আগে একটি রঙের নাম লিখুন অথবা "N/A" নির্বাচন করুন।'
          : 'Enter a Color Name or check "N/A (No color)" before adding or uploading a photo.';
      setValidationError(msg);
      if (onError) onError(msg);
      return null;
    }
    setValidationError('');
    return resolvedColorLabel;
  };

  const attachNewPhoto = (url: string, label: string) => {
    const trimmedUrl = url.trim();
    if (!trimmedUrl) return;
    const nextImages = images.includes(trimmedUrl) ? images : [...images, trimmedUrl];
    onImagesChange(nextImages);
    onColorOptionsChange(upsertImageColorLink(colorOptions, trimmedUrl, label));
    setNewImageUrl('');
    if (onNotify) {
      onNotify(
        lang === 'bn'
          ? `ছবি যুক্ত হয়েছে (${label})।`
          : `Product photo added (${label}).`
      );
    }
  };

  const handleAddUrl = () => {
    const label = ensureColorReady();
    if (!label) return;
    if (!newImageUrl.trim()) {
      const msg =
        lang === 'bn' ? 'একটি ছবির URL লিখুন।' : 'Please paste an image URL first.';
      setValidationError(msg);
      return;
    }
    attachNewPhoto(newImageUrl, label);
  };

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    const label = ensureColorReady();
    if (!label) return;
    void onUploadImage(
      f,
      'products',
      (uploadedUrl) => {
        attachNewPhoto(uploadedUrl, label);
      },
      'products'
    );
  };

  const handleRemoveImage = (idx: number) => {
    const removedUrl = images[idx];
    const nextImages = images.filter((_, i) => i !== idx);
    onImagesChange(nextImages);
    onColorOptionsChange(
      colorOptions
        .map((opt) => ({
          ...opt,
          images: (opt.images || []).filter((img) => img !== removedUrl),
        }))
        .filter((opt) => (opt.images && opt.images.length > 0) || opt.name.trim().length > 0)
    );
    if (editingIdx === idx) setEditingIdx(null);
  };

  const beginEditColor = (idx: number, imgUrl: string) => {
    const current = findLinkedColorForImage(imgUrl, colorOptions);
    setEditingIdx(idx);
    setEditNaDraft(!current || isColorNotApplicable(current));
    setEditColorDraft(!current || isColorNotApplicable(current) ? '' : current);
  };

  const saveEditColor = (imgUrl: string) => {
    const previousColor = findLinkedColorForImage(imgUrl, colorOptions);
    const nextLabel = editNaDraft ? 'N/A' : editColorDraft.trim();
    if (!editNaDraft && !nextLabel) {
      setValidationError(
        lang === 'bn'
          ? 'রঙের নাম খালি রাখা যাবে না অথবা "N/A" টিক দিন।'
          : 'Color Name cannot be empty — enter a name or check "N/A".'
      );
      return;
    }
    setValidationError('');

    let updatedOptions = upsertImageColorLink(colorOptions, imgUrl, nextLabel);

    // Sync variants[].color when renaming an existing named color to another named color
    if (
      previousColor &&
      !isColorNotApplicable(previousColor) &&
      !editNaDraft &&
      previousColor.trim().toLowerCase() !== nextLabel.toLowerCase()
    ) {
      const prevLower = previousColor.trim().toLowerCase();
      updatedOptions = updatedOptions.map((opt) =>
        opt.name.trim().toLowerCase() === prevLower
          ? { ...opt, name: nextLabel }
          : opt
      );
      const nextVariants = variants.map((v) =>
        (v.color || '').trim().toLowerCase() === prevLower
          ? { ...v, color: nextLabel }
          : v
      );
      onVariantsChange(nextVariants);
    }

    onColorOptionsChange(updatedOptions);
    setEditingIdx(null);
    if (onNotify) {
      onNotify(
        lang === 'bn'
          ? `ছবির রঙ হালনাগাদ হয়েছে: ${nextLabel}`
          : `Photo color updated to "${nextLabel}" and synced with variants.`
      );
    }
  };

  return (
    <div className="p-4 rounded-lg bg-dp-paper-muted border border-dp-ink/10 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-xs font-semibold text-dp-accent-deep">
          {lang === 'bn'
            ? `প্রোডাক্ট ছবি ও রঙ লিংকিং (${images.length})`
            : `Product Images & Color Linking (${images.length})`}
        </div>
        <span className="text-[10px] text-dp-ink-soft">
          {lang === 'bn'
            ? 'রঙের নাম অথবা N/A বাধ্যতামূলক'
            : 'Color Name or N/A required per new photo'}
        </span>
      </div>

      {/* Gallery thumbnails with inline Edit Color */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        {images.map((imgUrl, idx) => {
          const linkedColor = findLinkedColorForImage(imgUrl, colorOptions);
          const isEditing = editingIdx === idx;
          return (
            <div
              key={`${imgUrl}-${idx}`}
              className="flex items-start gap-2.5 p-2 rounded-lg bg-white border border-dp-ink/12"
            >
              <div className="relative w-14 h-18 rounded overflow-hidden border border-dp-ink/12 shrink-0">
                <img src={imgUrl} alt="" className="w-full h-full object-cover object-top" />
                {images.length > 1 && (
                  <button
                    type="button"
                    onClick={() => handleRemoveImage(idx)}
                    aria-label="Remove image"
                    className="absolute top-0.5 right-0.5 w-4 h-4 rounded-full bg-dp-ink/85 text-white text-[10px] flex items-center justify-center hover:bg-red-700"
                  >
                    <Trash2 className="w-2.5 h-2.5" />
                  </button>
                )}
              </div>
              <div className="flex-1 min-w-0 space-y-1.5 text-[11px]">
                {isEditing ? (
                  <div className="space-y-1.5">
                    <input
                      value={editColorDraft}
                      disabled={editNaDraft}
                      onChange={(e) => setEditColorDraft(e.target.value)}
                      placeholder="e.g. Emerald Green"
                      className="atelier-input text-[11px] px-2 py-1 disabled:opacity-50"
                    />
                    <div className="flex items-center justify-between gap-2">
                      <label className="inline-flex items-center gap-1 text-[10px] text-dp-ink-soft cursor-pointer">
                        <input
                          type="checkbox"
                          checked={editNaDraft}
                          onChange={(e) => setEditNaDraft(e.target.checked)}
                          className="accent-dp-accent"
                        />
                        <span>N/A</span>
                      </label>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => saveEditColor(imgUrl)}
                          className="px-2 py-0.5 rounded bg-dp-ink text-dp-accent-dark text-[10px] font-semibold inline-flex items-center gap-1"
                        >
                          <Check className="w-3 h-3" />
                          <span>Save</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingIdx(null)}
                          className="p-0.5 text-dp-ink-soft hover:text-dp-ink"
                          aria-label="Cancel color edit"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                ) : (
                  <>
                    <div className="flex items-center justify-between gap-1.5">
                      <span
                        className={`inline-flex items-center px-1.5 py-0.5 rounded border text-[10px] font-semibold ${
                          linkedColor && !isColorNotApplicable(linkedColor)
                            ? 'bg-dp-paper-muted border-dp-accent/50 text-dp-ink'
                            : 'bg-dp-paper border-dp-ink/15 text-dp-ink-soft'
                        }`}
                      >
                        {linkedColor && !isColorNotApplicable(linkedColor) ? linkedColor : 'N/A'}
                      </span>
                      <button
                        type="button"
                        onClick={() => beginEditColor(idx, imgUrl)}
                        className="inline-flex items-center gap-1 text-[10px] text-dp-accent-deep hover:underline font-medium shrink-0"
                      >
                        <Pencil className="w-3 h-3" />
                        <span>{lang === 'bn' ? 'রঙ বদলান' : 'Edit Color'}</span>
                      </button>
                    </div>
                    <div className="text-[10px] text-dp-ink-soft truncate font-mono-num">
                      {imgUrl}
                    </div>
                  </>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Mandatory Color / N/A selector before adding URL or uploading */}
      <div className="pt-2 border-t border-dp-ink/10 space-y-2">
        <div className="flex flex-wrap items-center gap-2.5">
          <input
            value={targetColor}
            disabled={isNotApplicable}
            onChange={(e) => {
              setTargetColor(e.target.value);
              if (validationError) setValidationError('');
            }}
            placeholder={lang === 'bn' ? 'রঙের নাম (যেমন: Maroon)' : 'Color Name (e.g. Emerald Green)'}
            className="atelier-input flex-1 min-w-[160px] text-xs py-1.5 disabled:opacity-50"
          />
          <label className="inline-flex items-center gap-1.5 text-xs text-dp-ink cursor-pointer shrink-0 px-2.5 py-1.5 rounded border border-dp-ink/15 bg-white">
            <input
              type="checkbox"
              checked={isNotApplicable}
              onChange={(e) => {
                setIsNotApplicable(e.target.checked);
                if (validationError) setValidationError('');
              }}
              className="accent-dp-accent"
            />
            <span>{lang === 'bn' ? 'N/A (রঙ প্রযোজ্য নয়)' : 'N/A'}</span>
          </label>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <AdminUploadThumb
            url={images[images.length - 1] || ''}
            alt={lang === 'bn' ? 'সর্বশেষ প্রোডাক্ট ছবি প্রিভিউ' : 'Latest product image preview'}
            objectFit="cover"
            size="sm"
          />
          <input
            placeholder="Add Image URL..."
            value={newImageUrl}
            onChange={(e) => setNewImageUrl(e.target.value)}
            className="atelier-input flex-1 min-w-[160px] text-xs py-1.5"
          />
          <button
            type="button"
            onClick={handleAddUrl}
            className="atelier-btn-secondary px-3 py-1.5 text-xs disabled:opacity-45"
          >
            Add URL
          </button>
          <label className="atelier-btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs cursor-pointer">
            <Upload className="w-3.5 h-3.5 text-dp-accent-deep" />
            <span>Upload</span>
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp"
              className="hidden"
              onChange={handleFileChange}
            />
          </label>
        </div>

        {validationError && (
          <p className="text-[11px] text-red-700 font-medium">{validationError}</p>
        )}
      </div>
    </div>
  );
}
