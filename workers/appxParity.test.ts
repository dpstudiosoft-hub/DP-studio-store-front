import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { toReadableErrorMessage } from '../src/lib/readableError';
import { calculateCartTotals, calculateShippingFee } from '../src/lib/commerce';
import { buildClientsHistoryFromRecords } from '../src/lib/clientsHistory';
import {
  buildPublicAiSummary,
  normalizeOpenAiEndpoint,
  validateAiEndpointUrl,
} from './aiProvider';
import { detectFontSignature } from './mediaPipeline';
import { dispatchSmsAlert, dispatchTelegramAlert, dispatchWhatsAppAlert } from './notificationService';

test('T02: toReadableErrorMessage recursively unwraps nested JSON and object errors without React #31', () => {
  const nested = JSON.stringify({
    error: {
      code: 429,
      status: 'RESOURCE_EXHAUSTED',
      message: 'Quota exceeded for model.',
    },
  });
  const msg = toReadableErrorMessage(new Error(nested));
  assert.ok(msg.includes('Quota exceeded for model.'));
  assert.ok(msg.includes('429'));

  // Circular reference safety
  const cyclic: Record<string, unknown> = {};
  cyclic.self = cyclic;
  assert.equal(toReadableErrorMessage(cyclic, 'Safe fallback'), 'Safe fallback');

  // Empty fallback
  assert.equal(toReadableErrorMessage('', 'Default msg'), 'Default msg');
});

test('T04: validateAiEndpointUrl blocks SSRF targets and permits public HTTPS', () => {
  const blocked = [
    'http://api.openai.com/v1/chat/completions',
    'https://localhost/v1/chat/completions',
    'https://sub.localhost/v1',
    'https://mybox.local/api',
    'https://service.internal/v1',
    'https://metadata.google.internal/computeMetadata/v1/',
    'https://user:pass@openrouter.ai/api/v1',
    'https://127.0.0.1/api',
    'https://10.0.0.5/api',
    'https://169.254.169.254/latest/meta-data',
    'https://172.16.0.1/api',
    'https://192.168.1.10/api',
    'https://[::1]/api',
    'https://[fe80::1]/api',
  ];
  for (const url of blocked) {
    const res = validateAiEndpointUrl(url);
    assert.equal(res.ok, false, `Expected SSRF guard to block ${url}`);
  }

  assert.equal(validateAiEndpointUrl('https://openrouter.ai/api/v1/chat/completions').ok, true);
  assert.equal(
    normalizeOpenAiEndpoint('https://openrouter.ai/api/v1'),
    'https://openrouter.ai/api/v1/chat/completions'
  );
  assert.equal(
    normalizeOpenAiEndpoint('https://api.example.com'),
    'https://api.example.com/v1/chat/completions'
  );
});

test('T04: buildPublicAiSummary masks keys and never falsely reports Key Saved when empty', () => {
  const cleared = buildPublicAiSummary(
    { provider: 'openai_compatible', apiKey: '', model: 'gpt-4o-mini', baseUrl: 'https://openrouter.ai/api/v1/chat/completions' },
    { GEMINI_API_KEY: 'gm-secret-should-not-leak' }
  );
  assert.equal(cleared.hasApiKey, false);
  assert.equal(cleared.maskedApiKey, '');
  assert.equal(cleared.source, 'none');

  const saved = buildPublicAiSummary(
    { provider: 'openai_compatible', apiKey: 'sk-1234567890abcdef', model: 'gpt-4o-mini' },
    {}
  );
  assert.equal(saved.hasApiKey, true);
  assert.equal(saved.source, 'database');
  assert.ok(!saved.maskedApiKey.includes('567890ab'));
  assert.ok(saved.maskedApiKey.includes('••••'));
});

test('T05: 3-zone delivery pricing supports dhaka, sub_dhaka, and outside_dhaka', () => {
  assert.equal(calculateShippingFee('dhaka', 1500, 5000, 70, 130, 100), 70);
  assert.equal(calculateShippingFee('sub_dhaka', 1500, 5000, 70, 130, 100), 100);
  assert.equal(calculateShippingFee('outside_dhaka', 1500, 5000, 70, 130, 100), 130);
  assert.equal(calculateShippingFee('sub_dhaka', 5200, 5000, 70, 130, 100), 0);

  const totals = calculateCartTotals([{ unitPriceBDT: 2000, quantity: 1 }], 'sub_dhaka', 5000, 70, 130, 0, 100);
  assert.equal(totals.deliveryFeeBDT, 100);
  assert.equal(totals.totalBDT, 2100);
});

test('T08: detectFontSignature validates WOFF2/WOFF/OTF/TTF magic bytes and blocks SVG/HTML', () => {
  assert.equal(detectFontSignature(new Uint8Array([0x77, 0x4f, 0x46, 0x32, 0x00]))?.ext, 'woff2');
  assert.equal(detectFontSignature(new Uint8Array([0x77, 0x4f, 0x46, 0x46, 0x00]))?.ext, 'woff');
  assert.equal(detectFontSignature(new Uint8Array([0x4f, 0x54, 0x54, 0x4f, 0x00]))?.ext, 'otf');
  assert.equal(detectFontSignature(new Uint8Array([0x00, 0x01, 0x00, 0x00, 0x00]))?.ext, 'ttf');

  const fakeSvg = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"></svg>');
  assert.equal(detectFontSignature(fakeSvg), null);
});

test('T06: buildClientsHistoryFromRecords flags customers with >= 2 cancelled/failed orders as yellow', () => {
  const res = buildClientsHistoryFromRecords({
    customers: [],
    orders: [
      { id: '1', orderNumber: 'DP-1', customerName: 'Test A', customerPhone: '01711111111', status: 'cancelled', totalBDT: 1000, items: [] },
      { id: '2', orderNumber: 'DP-2', customerName: 'Test A', customerPhone: '+8801711111111', status: 'pending', paymentVerificationStatus: 'failed', totalBDT: 1200, items: [] },
      { id: '3', orderNumber: 'DP-3', customerName: 'Test B', customerPhone: '01822222222', status: 'delivered', totalBDT: 2000, items: [] },
    ],
  });
  const flagged = res.clients.find((c) => c.normalizedPhone === '01711111111');
  const clean = res.clients.find((c) => c.normalizedPhone === '01822222222');
  assert.equal(flagged?.cancelledCount, 2);
  assert.equal(flagged?.autoRiskFlag, 'yellow');
  assert.equal(clean?.cancelledCount, 0);
  assert.equal(clean?.autoRiskFlag, 'green');
});

test('T07: multi-channel alerts honestly report skipped when unconfigured', async () => {
  const sms = await dispatchSmsAlert({ recipient: '01711111111', message: 'Test', env: {} });
  const tg = await dispatchTelegramAlert({ text: 'Test', env: {} });
  const wa = await dispatchWhatsAppAlert({ text: 'Test', env: {} });
  assert.equal(sms.status, 'skipped');
  assert.equal(tg.status, 'skipped');
  assert.equal(wa.status, 'skipped');
});

test('T01: 20261223015000_appx_v2_parity.sql defines 20-table parity, risk columns, 3-zone RPCs, and buckets', () => {
  const sqlPath = path.join(process.cwd(), 'supabase', 'migrations', '20261223015000_appx_v2_parity.sql');
  const sql = fs.readFileSync(sqlPath, 'utf8');
  for (const symbol of [
    'public.customer_risk_flags',
    'public.sms_logs',
    'review_required',
    'review_reason',
    'review_action',
    "'sub_dhaka'",
    'public.manage_admin_account_by_email',
    'public.update_order_status_atomic',
    'public.place_order_atomic',
    'subDhakaDeliveryFee',
    'fuglu-media',
    'order-payment-proofs',
    "notify pgrst, 'reload schema'",
  ]) {
    assert.ok(sql.includes(symbol), `Expected migration to define ${symbol}`);
  }
});

test('T03: Permissions-Policy allows microphone=(self) in both _headers and workers/index.ts', () => {
  const headers = fs.readFileSync(path.join(process.cwd(), 'public', '_headers'), 'utf8');
  const worker = fs.readFileSync(path.join(process.cwd(), 'workers', 'index.ts'), 'utf8');
  assert.ok(headers.includes('microphone=(self)'));
  assert.ok(worker.includes('microphone=(self)'));
});

test('T12: AdminPortal matches exact AppX v2.0 13-tab order, headings, *Super Admin Only remarks, and Daily Summary labels', () => {
  const adminSrc = fs.readFileSync(path.join(process.cwd(), 'src', 'components', 'AdminPortal.tsx'), 'utf8');
  const expectedOrder = [
    "'orders'",
    "'review'",
    "'analytics'",
    "'cms'",
    "'catalog'",
    "'promo'",
    "'payments'",
    "'tracking'",
    "'seo'",
    "'admins'",
    "'ai'",
    "'clients'",
    "'logs'",
  ];
  const tabsBlockStart = adminSrc.indexOf('const tabs:');
  const tabsBlockEnd = adminSrc.indexOf('const visibleTabs =', tabsBlockStart);
  assert.ok(tabsBlockStart > -1 && tabsBlockEnd > tabsBlockStart);
  const tabsBlock = adminSrc.slice(tabsBlockStart, tabsBlockEnd);

  let lastIdx = -1;
  for (const idToken of expectedOrder) {
    const pos = tabsBlock.indexOf(`id: ${idToken}`);
    assert.ok(pos > lastIdx, `Expected tab ${idToken} in exact AppX v2.0 order`);
    lastIdx = pos;
  }

  for (const label of [
    'Orders & Inbox',
    'Review & Action',
    'Analytics & Reports',
    'Site, Logo & CMS',
    'Categories & Products',
    'Promo Codes & Funnels',
    'Payment Config',
    'Tracking, GA4 & CAPI',
    'SEO & Search Console',
    'Admin Roles & RBAC',
    'AI & Agents',
    'Clients & Purchase History',
    'System Logs & Traffic',
  ]) {
    assert.ok(tabsBlock.includes(label), `Expected exact tab heading "${label}"`);
  }

  assert.ok(adminSrc.includes('*Super Admin Only'));
  for (const summaryLabel of ['DAILY SUMMARY', 'Deliv Pending', 'Deliv Done', 'Cancelled', 'Total Sell']) {
    assert.ok(adminSrc.includes(summaryLabel), `Expected Daily Summary label "${summaryLabel}"`);
  }
  assert.ok(adminSrc.includes('subDhakaDeliveryFee'), 'Expected Sub-Dhaka fee editor in Tab 04');
  assert.ok(adminSrc.includes('01 Global') && adminSrc.includes('07 Typography & Fonts'));
  assert.ok(adminSrc.includes('01 · Main Category Box') && adminSrc.includes('03 · Scoped Product Editor'));
  assert.ok(adminSrc.includes('Compare Price / Regular (Optional)'));
  assert.ok(adminSrc.includes('Cascade Permanent Delete'));
  assert.ok(!adminSrc.includes('window.confirm('));
});

test('T13: Hero slideshow enforces 3-5s crossfade interval, CMS editors exist, and crest stays inside hero margin', async () => {
  const { clampHeroSlideIntervalMs, HERO_SLIDE_MIN_MS, HERO_SLIDE_MAX_MS } = await import(
    '../src/components/HeroMediaFrame'
  );
  assert.equal(HERO_SLIDE_MIN_MS, 3000);
  assert.equal(HERO_SLIDE_MAX_MS, 5000);
  assert.equal(clampHeroSlideIntervalMs(1000), 3000);
  assert.equal(clampHeroSlideIntervalMs(4000), 4000);
  assert.equal(clampHeroSlideIntervalMs(9000), 5000);

  const heroPanel = fs.readFileSync(
    path.join(process.cwd(), 'src', 'components', 'admin', 'AdminHeroCmsPanel.tsx'),
    'utf8'
  );
  assert.ok(heroPanel.includes('Remove Solid BG'));
  assert.ok(heroPanel.includes('HERO_SLIDE_MIN_MS') && heroPanel.includes('HERO_SLIDE_MAX_MS'));
  assert.ok(heroPanel.includes('min={56}') && heroPanel.includes('max={180}'));

  const fontCard = fs.readFileSync(
    path.join(process.cwd(), 'src', 'components', 'admin', 'AdminFontImporterCard.tsx'),
    'utf8'
  );
  assert.ok(fontCard.includes('Confirm &amp; Apply') && fontCard.includes('Cancel'));

  const appSrc = fs.readFileSync(path.join(process.cwd(), 'src', 'App.tsx'), 'utf8');
  assert.ok(!appSrc.includes('-bottom-6 -left-6'), 'Hero seal must not overflow outside hero frame');
});

test('T14: Clients tab has Red/Green risk controls and System Logs has Notification Test Dispatcher', () => {
  const clientsSrc = fs.readFileSync(
    path.join(process.cwd(), 'src', 'components', 'admin', 'AdminClientsSection.tsx'),
    'utf8'
  );
  assert.ok(clientsSrc.includes('/api/admin/customers/risk-flag'));
  assert.ok(clientsSrc.includes('Green (Safe)') && clientsSrc.includes('Red (Isolate to Review)'));
  assert.ok(clientsSrc.includes('Yellow Warn'));

  const logsSrc = fs.readFileSync(
    path.join(process.cwd(), 'src', 'components', 'admin', 'AdminSystemLogsSection.tsx'),
    'utf8'
  );
  assert.ok(logsSrc.includes('/api/admin/notifications/test'));
  assert.ok(logsSrc.includes('/api/admin/sms-logs'));
  assert.ok(logsSrc.includes('Notification Test Dispatcher'));
});

test('T15: AI provider hardening uses 45s/25s timeouts, JSON fallback retry, extractJsonObject, and masked non-password input', () => {
  const aiSrc = fs.readFileSync(path.join(process.cwd(), 'workers', 'aiProvider.ts'), 'utf8');
  assert.ok(aiSrc.includes('45000') && aiSrc.includes('25000'));
  assert.ok(aiSrc.includes('extractJsonObject'));
  assert.ok(aiSrc.includes('response_format'));
  assert.ok(aiSrc.includes('isAbortTimeoutError'));

  const aiCard = fs.readFileSync(
    path.join(process.cwd(), 'src', 'components', 'admin', 'AdminAiProviderCard.tsx'),
    'utf8'
  );
  assert.ok(aiCard.includes('WebkitTextSecurity'));
  assert.ok(aiCard.includes('data-bwignore="true"'));
  assert.ok(aiCard.includes('data-lpignore="true"'));
  assert.ok(aiCard.includes('data-1p-ignore="true"'));
  assert.ok(aiCard.includes('autoComplete="new-password"'));
});

test('T16: Admin API supports 42804 text[] fallback, none risk flag, reviewAction forwarding, and SQL v2.1 migration', () => {
  const adminApi = fs.readFileSync(path.join(process.cwd(), 'workers', 'adminApi.ts'), 'utf8');
  assert.ok(adminApi.includes('42804'));
  assert.ok(adminApi.includes("'none'"));
  assert.ok(adminApi.includes('review_required') && adminApi.includes('review_action'));
  assert.ok(adminApi.includes("'/api/admin/promo-pages'"));

  const sqlPath = path.join(process.cwd(), 'supabase', 'migrations', '20261223023000_appx_v2_1_parity.sql');
  const sql = fs.readFileSync(sqlPath, 'utf8');
  assert.ok(sql.includes("'none'"));
  assert.ok(sql.includes('recipient_phone'));
  assert.ok(sql.includes("'not_configured'"));
  assert.ok(sql.includes("notify pgrst, 'reload schema'"));
});

test('T17: Bengali shaping rule forces letter-spacing: 0 and AboutShowcasePage implements fluid 3-col sketch layout', () => {
  const css = fs.readFileSync(path.join(process.cwd(), 'src', 'index.css'), 'utf8');
  assert.ok(css.includes('html[lang="bn"]'));
  assert.ok(css.includes('letter-spacing: 0 !important'));

  const aboutSrc = fs.readFileSync(
    path.join(process.cwd(), 'src', 'components', 'AboutShowcasePage.tsx'),
    'utf8'
  );
  assert.ok(aboutSrc.includes('max-w-[1440px]'));
  assert.ok(aboutSrc.includes('lg:grid-cols-[minmax(240px,1fr)_minmax(0,2.15fr)_minmax(240px,1fr)]'));
  assert.ok(aboutSrc.includes('pb-28 sm:pb-16'));
  assert.ok(aboutSrc.includes('referrerPolicy="no-referrer"'));
  assert.ok(aboutSrc.includes("'Escape'") && aboutSrc.includes("'ArrowLeft'") && aboutSrc.includes("'ArrowRight'"));
  assert.ok(aboutSrc.includes('order-1 lg:order-2'));
});

test('T18: Review tab has 5 exact operator actions, Hero supports static/slideshow/video & ambient, CMS has All/3A-3C & Tab 05 delete buttons', () => {
  const reviewSrc = fs.readFileSync(
    path.join(process.cwd(), 'src', 'components', 'admin', 'AdminReviewSection.tsx'),
    'utf8'
  );
  for (const label of [
    'Approve → Move to Pending',
    'Call Customer First',
    'Hold for Deposit',
    'Mark Safe (Green)',
    'Reject / Cancel Order',
  ]) {
    assert.ok(reviewSrc.includes(label), `Expected exact Review action "${label}"`);
  }

  const heroSrc = fs.readFileSync(path.join(process.cwd(), 'src', 'components', 'HeroMediaFrame.tsx'), 'utf8');
  assert.ok(heroSrc.includes('heroMode') && heroSrc.includes('heroAmbientEffect') && heroSrc.includes('heroVideoUrl'));

  const heroPanel = fs.readFileSync(
    path.join(process.cwd(), 'src', 'components', 'admin', 'AdminHeroCmsPanel.tsx'),
    'utf8'
  );
  assert.ok(heroPanel.includes('heroShowLogoBadge') && heroPanel.includes('glow_blur'));

  const adminSrc = fs.readFileSync(path.join(process.cwd(), 'src', 'components', 'AdminPortal.tsx'), 'utf8');
  assert.ok(adminSrc.includes('All (01–07)'));
  assert.ok(adminSrc.includes('sticky top-[72px] z-20'));
  assert.ok(adminSrc.includes('3A · Vision') && adminSrc.includes('3B · Group Photo') && adminSrc.includes('3C · Showroom'));
  assert.ok(adminSrc.includes('Delete Subcategory & All'));
});
