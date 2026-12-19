export type ActiveRoute =
  | 'home'
  | 'shop'
  | 'collections'
  | 'wholesale'
  | 'promo'
  | 'wishlist'
  | 'about'
  | 'faq'
  | 'contact'
  | 'shipping'
  | 'returns'
  | 'privacy'
  | 'terms'
  | 'track'
  | 'account'
  | 'admin'
  | 'not_found';

export type SortOption = 'featured' | 'newest' | 'price_asc' | 'price_desc';
export type SitePalette = 'jade-mist' | 'cerulean-amber' | 'classic-gold';

export const CART_STORAGE_KEY = 'dp_bag_v1';
export const WISHLIST_STORAGE_KEY = 'dp_wishlist_v1';
export const VISITOR_ID_KEY = 'dp_visitor_v1';
export const SESSION_ID_KEY = 'dp_session_v1';
export const PALETTE_STORAGE_KEY = 'dp_fashion_palette_v1';

export const PALETTE_OPTIONS: {
  id: SitePalette;
  labelEn: string;
  labelBn: string;
  swatchClass: string;
}[] = [
  { id: 'jade-mist', labelEn: 'Jade & Mist', labelBn: 'জেড ও মিস্ট', swatchClass: 'bg-[#1F7A60]' },
  {
    id: 'cerulean-amber',
    labelEn: 'Cerulean & Amber',
    labelBn: 'সেরুলিয়ান ও অ্যাম্বার',
    swatchClass: 'bg-[#C78E28]',
  },
  { id: 'classic-gold', labelEn: 'Classic Gold', labelBn: 'ক্লাসিক গোল্ড', swatchClass: 'bg-[#C6A15B]' },
];

export const ROUTE_PATHS: Record<Exclude<ActiveRoute, 'not_found'>, string> = {
  home: '/',
  shop: '/shop',
  collections: '/collections',
  wholesale: '/wholesale',
  promo: '/promo',
  wishlist: '/wishlist',
  track: '/track',
  about: '/about',
  faq: '/faq',
  contact: '/contact',
  shipping: '/shipping',
  returns: '/returns',
  privacy: '/privacy',
  terms: '/terms',
  account: '/account',
  admin: '/admin',
};

export const FABRIC_CARDS = [
  {
    key: 'Georgette',
    labelEn: 'Georgette',
    labelBn: 'জর্জেট',
    descEn: 'Fluid drape & heavy multi-head embroidery for festive wear',
    descBn: 'উৎসব ও অনুষ্ঠানের জন্য সূক্ষ্ম এমব্রয়ডার্ড জর্জেট',
    image: '/src/assets/images/dp_georgette_embroidery_1796980745198.jpg',
  },
  {
    key: 'Lawn',
    labelEn: 'Swiss Lawn',
    labelBn: 'সুইস লন',
    descEn: 'Colorfast digital prints tailored for humid weather comfort',
    descBn: 'গরমে আরামদায়ক ও রঙ-পাকা ডিজিটাল প্রিন্টেড লন',
    image: '/src/assets/images/dp_lawn_printed_1796980746155.jpg',
  },
  {
    key: 'Cotton',
    labelEn: 'Combed Cotton',
    labelBn: 'কম্বড কটন',
    descEn: 'Pre-shrunk breathable weaves with crisp daily structure',
    descBn: 'দৈনন্দিন ব্যবহারের জন্য প্রি-শ্রাঙ্ক নরম সুতি থ্রি-পিস',
    image: '/src/assets/images/dp_cotton_chikankari_1796980746006.jpg',
  },
  {
    key: 'Silk & Organza',
    labelEn: 'Silk & Organza',
    labelBn: 'সিল্ক ও অর্গানজা',
    descEn: 'Sheer zari-bordered dupattas paired with tailored kameez',
    descBn: 'জারি বর্ডার অর্গানজা ওড়না ও সিল্ক ব্লেন্ড কালেকশন',
    image: '/src/assets/images/dp_festive_three_piece_1796980745547.jpg',
  },
];

export const WORK_TYPES = [
  {
    key: 'Embroidery',
    labelEn: 'Multi-Head Embroidery',
    labelBn: 'মাল্টি-হেড এমব্রয়ডারি',
    captionEn: 'Resham & tonal floral threadwork produced on our floor',
    captionBn: 'নিজস্ব কারখানায় রেশম ও ফ্লোরাল সুতার কাজ',
  },
  {
    key: 'Printed',
    labelEn: 'Digital Printed',
    labelBn: 'ডিজিটাল প্রিন্ট',
    captionEn: 'Crisp Pakistani-inspired botanical & geometric motifs',
    captionBn: 'পাকিস্তানি অনুপ্রাণিত স্পষ্ট ফ্লোরাল ও জ্যামিতিক প্রিন্ট',
  },
  {
    key: 'Chikankari',
    labelEn: 'Chikankari',
    labelBn: 'চিকনকারি',
    captionEn: 'Textured schiffli & shadow-stitch panels with lace edging',
    captionBn: 'সূক্ষ্ম শিফলি ও চিকনকারি প্যানেলের আভিজাত্য',
  },
  {
    key: 'Zari & Sequin',
    labelEn: 'Zari & Sequin',
    labelBn: 'জারি ও সিকুইন',
    captionEn: 'Metallic zari borders and restrained evening shimmer',
    captionBn: 'দাওয়াত ও উৎসবের উপযোগী জারি ও সিকুইন বর্ডার',
  },
];

export function parsePathname(pathname: string): {
  route: ActiveRoute;
  productSlug?: string;
  categorySlug?: string;
} {
  const clean = pathname.replace(/\/+$/, '') || '/';
  if (clean.startsWith('/product/')) {
    return { route: 'shop', productSlug: decodeURIComponent(clean.slice('/product/'.length)) };
  }
  if (clean.startsWith('/category/')) {
    return { route: 'shop', categorySlug: decodeURIComponent(clean.slice('/category/'.length)) };
  }
  if (clean === '/promo' || clean.startsWith('/promo/')) {
    return { route: 'promo' };
  }
  if (clean === '/admin/login') {
    return { route: 'admin' };
  }
  const match = (Object.entries(ROUTE_PATHS) as [ActiveRoute, string][]).find(
    ([, p]) => p === clean
  );
  return { route: match ? match[0] : 'not_found' };
}

export function getOrCreateAnalyticsIds(): {
  visitorId: string;
  sessionId: string;
  isNewSession: boolean;
} {
  let visitorId = `vis-${Math.random().toString(36).slice(2, 10)}`;
  let sessionId = `ses-${Math.random().toString(36).slice(2, 10)}`;
  let isNewSession = false;

  try {
    const existingVid = localStorage.getItem(VISITOR_ID_KEY);
    if (existingVid) {
      visitorId = existingVid;
    } else {
      localStorage.setItem(VISITOR_ID_KEY, visitorId);
    }
    const existingSid = sessionStorage.getItem(SESSION_ID_KEY);
    if (existingSid) {
      sessionId = existingSid;
    } else {
      sessionStorage.setItem(SESSION_ID_KEY, sessionId);
      isNewSession = true;
    }
  } catch {
    isNewSession = true;
  }

  return { visitorId, sessionId, isNewSession };
}

export function readGuestWishlist(): string[] {
  try {
    const raw = localStorage.getItem(WISHLIST_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === 'string') : [];
  } catch {
    return [];
  }
}

export function splitHeroHeadline(title: string): { firstWord: string; rest: string } {
  const trimmed = title.trim();
  const idx = trimmed.search(/\s+/);
  if (idx === -1) return { firstWord: trimmed, rest: '' };
  return {
    firstWord: trimmed.slice(0, idx),
    rest: trimmed.slice(idx),
  };
}
