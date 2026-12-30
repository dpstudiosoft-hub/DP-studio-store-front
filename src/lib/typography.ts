export type TypographyRole = 'logo' | 'heading' | 'body' | 'nav' | 'product';
export type FontLanguageScope = 'both' | 'bn' | 'en';

export interface FontPresetOption {
  id: string;
  label: string;
  familyName: string;
  languageScope: FontLanguageScope;
  recommendedRoles: TypographyRole[];
  googleCssUrl?: string;
  previewSampleEn: string;
  previewSampleBn: string;
}

export interface TypographyRoleEntry {
  presetId?: string;
  familyName: string;
  fontUrl?: string;
  googleCssUrl?: string;
  languageScope: FontLanguageScope;
  isCustomUpload?: boolean;
}

export type TypographyConfig = Partial<Record<TypographyRole, TypographyRoleEntry>>;

export const DEFAULT_TYPOGRAPHY_ROLES: Array<{
  role: TypographyRole;
  labelEn: string;
  labelBn: string;
  descEn: string;
  descBn: string;
}> = [
  {
    role: 'logo',
    labelEn: 'Logo Wordmark',
    labelBn: 'লোগো ওয়ার্ডমার্ক',
    descEn: 'Displayed beside the geometric crest emblem in header & footer.',
    descBn: 'হেডার ও ফুটারে ব্র্যান্ড লোগোর নামের ফন্ট।',
  },
  {
    role: 'heading',
    labelEn: 'Headings (H1 / H2 / H3)',
    labelBn: 'হেডিং (H1 / H2 / H3)',
    descEn: 'Hero headlines, editorial section titles & modal titles.',
    descBn: 'হিরো টাইটেল, সেকশন হেডার ও মোডাল শিরোনাম।',
  },
  {
    role: 'body',
    labelEn: 'Body & General UI',
    labelBn: 'বডি ও সাধারণ টেক্সট',
    descEn: 'Descriptions, paragraphs, buttons & form labels.',
    descBn: 'বিবরণ, প্যারাগ্রাফ, বাটন ও ফর্ম টেক্সট।',
  },
  {
    role: 'nav',
    labelEn: 'Navigation Menu',
    labelBn: 'নেভিগেশন মেনু',
    descEn: 'Top sticky header links & mobile menu items.',
    descBn: 'টপ নেভিগেশন লিংক ও মোবাইল মেনু আইটেম।',
  },
  {
    role: 'product',
    labelEn: 'Product Titles & Cards',
    labelBn: 'প্রোডাক্ট কার্ড ও টাইটেল',
    descEn: 'Storefront product card titles and catalog detail headings.',
    descBn: 'স্টোরফ্রন্ট প্রোডাক্ট কার্ড ও ডিটেইল শিরোনাম।',
  },
];

export const BUILTIN_FONT_PRESETS: FontPresetOption[] = [
  {
    id: 'preset-playfair-display',
    label: 'Playfair Display (Atelier Serif)',
    familyName: 'Playfair Display',
    languageScope: 'en',
    recommendedRoles: ['heading', 'logo', 'product'],
    previewSampleEn: 'DP Fashion Unstitched Three-Piece',
    previewSampleBn: 'ডিপি ফ্যাশন থ্রি-পিস কালেকশন',
  },
  {
    id: 'preset-cormorant-garamond',
    label: 'Cormorant Garamond (Luxury Serif)',
    familyName: 'Cormorant Garamond',
    languageScope: 'en',
    recommendedRoles: ['heading', 'logo'],
    googleCssUrl:
      'https://fonts.googleapis.com/css2?family=Cormorant+Garamond:wght@500;600;700&display=swap',
    previewSampleEn: 'Heritage Embroidery & Loom Atelier',
    previewSampleBn: 'ঐতিহ্যবাহী সূক্ষ্ম এমব্রয়ডারি',
  },
  {
    id: 'preset-manrope',
    label: 'Manrope (Clean UI Sans)',
    familyName: 'Manrope',
    languageScope: 'en',
    recommendedRoles: ['body', 'nav', 'product'],
    previewSampleEn: 'Breathable Swiss Lawn & Combed Cotton',
    previewSampleBn: 'সুইস লন ও কম্বড কটন থ্রি-পিস',
  },
  {
    id: 'preset-plus-jakarta',
    label: 'Plus Jakarta Sans (Modern Sans)',
    familyName: 'Plus Jakarta Sans',
    languageScope: 'en',
    recommendedRoles: ['body', 'nav'],
    googleCssUrl:
      'https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700&display=swap',
    previewSampleEn: 'Direct from Factory · Nationwide Delivery',
    previewSampleBn: 'সরাসরি কারখানা থেকে সারা দেশে ডেলিভারি',
  },
  {
    id: 'preset-hind-siliguri',
    label: 'Hind Siliguri (বাংলা + English)',
    familyName: 'Hind Siliguri',
    languageScope: 'both',
    recommendedRoles: ['body', 'nav', 'product', 'heading'],
    previewSampleEn: 'DP Fashion · Unstitched Collection',
    previewSampleBn: 'ডিপি ফ্যাশন — আনস্টিচড থ্রি-পিস কালেকশন',
  },
  {
    id: 'preset-noto-serif-bengali',
    label: 'Noto Serif Bengali (বাংলা সেরিফ)',
    familyName: 'Noto Serif Bengali',
    languageScope: 'bn',
    recommendedRoles: ['heading', 'logo', 'product'],
    previewSampleEn: 'Festive Georgette & Zari Atelier',
    previewSampleBn: 'উৎসবের জর্জেট ও জারি এমব্রয়ডারি থ্রি-পিস',
  },
  {
    id: 'preset-tiro-bangla',
    label: 'Tiro Bangla (Editorial বাংলা)',
    familyName: 'Tiro Bangla',
    languageScope: 'bn',
    recommendedRoles: ['heading', 'body'],
    googleCssUrl:
      'https://fonts.googleapis.com/css2?family=Tiro+Bangla:ital@0;1&display=swap',
    previewSampleEn: 'Crafted in Bangladesh',
    previewSampleBn: 'নিজস্ব কারখানায় তৈরি প্রিমিয়াম থ্রি-পিস',
  },
  {
    id: 'preset-galada',
    label: 'Galada (বাংলা ক্যালিগ্রাফি)',
    familyName: 'Galada',
    languageScope: 'bn',
    recommendedRoles: ['logo', 'heading'],
    googleCssUrl: 'https://fonts.googleapis.com/css2?family=Galada&display=swap',
    previewSampleEn: 'DP Fashion Signature',
    previewSampleBn: 'ডিপি ফ্যাশন সিগনেচার',
  },
];

export function sanitizeFontFamilyName(raw: string): string {
  const cleaned = String(raw || '')
    .replace(/['"`\\;{}<>]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 64);
  return cleaned || 'DPUserCustomFont';
}

export function isSafeFontUrl(rawUrl: string): boolean {
  const val = String(rawUrl || '').trim();
  if (!val) return false;
  if (val.startsWith('/uploads/') || val.startsWith('/src/assets/')) return true;
  if (val.startsWith('data:font/') || val.startsWith('data:application/font')) return true;
  try {
    const parsed = new URL(val);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '::1' ||
      host === '0.0.0.0' ||
      host === '169.254.169.254' ||
      host.endsWith('.local') ||
      host.endsWith('.internal')
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

function escapeCssUrl(url: string): string {
  return url.replace(/['"\\()\n\r]/g, '');
}

function getSelectorForRole(role: TypographyRole, scope: FontLanguageScope): string {
  const baseSelectors: Record<TypographyRole, string[]> = {
    logo: ['.dp-logo-wordmark'],
    heading: ['h1', 'h2', 'h3', '.font-display', '.font-serif-brand'],
    body: ['body', '.font-sans-ui'],
    nav: ['.dp-nav-link'],
    product: ['.dp-product-title'],
  };
  const list = baseSelectors[role];
  if (scope === 'bn') {
    return list.map((sel) => `html[lang="bn"] ${sel}`).join(', ');
  }
  if (scope === 'en') {
    return list.map((sel) => `html[lang="en"] ${sel}`).join(', ');
  }
  return list.join(', ');
}

function getFallbackStackForRole(role: TypographyRole): string {
  if (role === 'logo' || role === 'heading') {
    return `var(--dp-font-display, Georgia, serif)`;
  }
  return `var(--dp-font-sans, system-ui, sans-serif)`;
}

export interface LegacyTypographyInput {
  headingFontUrl?: string;
  headingFontFamily?: string;
  bodyFontUrl?: string;
  bodyFontFamily?: string;
}

export function buildTypographyRuntimeCss(
  config?: TypographyConfig,
  legacy?: LegacyTypographyInput
): string {
  const chunks: string[] = [];
  const imports = new Set<string>();

  if (config && typeof config === 'object') {
    for (const { role } of DEFAULT_TYPOGRAPHY_ROLES) {
      const entry = config[role];
      if (!entry || !entry.familyName) continue;
      const safeFamily = sanitizeFontFamilyName(entry.familyName);
      if (entry.googleCssUrl && isSafeFontUrl(entry.googleCssUrl)) {
        imports.add(`@import url('${escapeCssUrl(entry.googleCssUrl)}');`);
      }
      if (entry.fontUrl && isSafeFontUrl(entry.fontUrl)) {
        chunks.push(
          `@font-face { font-family: '${safeFamily}'; src: url('${escapeCssUrl(entry.fontUrl)}'); font-display: swap; }`
        );
      }
      const selector = getSelectorForRole(role, entry.languageScope || 'both');
      const fallback = getFallbackStackForRole(role);
      chunks.push(`${selector} { font-family: '${safeFamily}', ${fallback}; }`);
    }
  }

  // Backward-compatible legacy heading/body custom font fields if role isn't overridden
  if (legacy) {
    if (!config?.heading?.familyName && legacy.headingFontUrl && legacy.headingFontFamily && isSafeFontUrl(legacy.headingFontUrl)) {
      const fam = sanitizeFontFamilyName(legacy.headingFontFamily);
      chunks.push(
        `@font-face { font-family: '${fam}'; src: url('${escapeCssUrl(legacy.headingFontUrl)}'); font-display: swap; }`,
        `.font-display { font-family: '${fam}', var(--dp-font-display, serif); }`
      );
    }
    if (!config?.body?.familyName && legacy.bodyFontUrl && legacy.bodyFontFamily && isSafeFontUrl(legacy.bodyFontUrl)) {
      const fam = sanitizeFontFamilyName(legacy.bodyFontFamily);
      chunks.push(
        `@font-face { font-family: '${fam}'; src: url('${escapeCssUrl(legacy.bodyFontUrl)}'); font-display: swap; }`,
        `body, .font-sans-ui { font-family: '${fam}', var(--dp-font-sans, sans-serif); }`
      );
    }
  }

  return [...imports, ...chunks].filter(Boolean).join('\n');
}
