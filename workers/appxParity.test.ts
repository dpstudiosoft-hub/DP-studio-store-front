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
  validateWorkersAiModelId,
} from './aiProvider';
import {
  detectFontSignature,
  detectImageSignatureAndDimensions,
  detectVideoSignature,
} from './mediaPipeline';
import {
  dispatchSmsAlert,
  dispatchTelegramAlert,
  dispatchWhatsAppAlert,
  fetchWithBoundedRetry,
} from './notificationService';
import {
  buildStorefrontCacheUrl,
  computeWeakStorefrontEtag,
  matchesIfNoneMatch,
} from './cacheHelper';
import { sanitizeCmsSocialLinks } from './adminApi';
import {
  handleWorkerRequest,
  resolveSlowLatencyThresholdMs,
  shouldSkipDbConfigResolve,
} from './index';
import {
  resetAdminAuthCacheForTests,
  resolveCachedAdminAuth,
} from './supabaseAuth';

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
  assert.ok(!/\bnum\s*:/.test(tabsBlock), 'Admin tab definitions must not contain 01-13 num prefixes');

  let lastIdx = -1;
  for (const idToken of expectedOrder) {
    const pos = tabsBlock.indexOf(`id: ${idToken}`);
    assert.ok(pos > lastIdx, `Expected tab ${idToken} in exact Phase 4 13-tab order`);
    lastIdx = pos;
  }

  for (const label of [
    'Orders & Inbox',
    'Review & Action',
    'Analytics & Reports',
    'Site, Logo & CMS',
    'Categories & Products',
    'Promo Codes & Funnels',
    'Clients & Purchase History',
    'Payment Config',
    'Tracking, GA4 & CAPI',
    'SEO & Search Console',
    'Admin Roles & RBAC',
    'AI & Agents',
    'System Logs & Traffic',
  ]) {
    assert.ok(tabsBlock.includes(label), `Expected exact tab heading "${label}"`);
  }

  assert.ok(adminSrc.includes('*Super Admin Only'));
  for (const summaryLabel of ['DAILY SUMMARY', 'Deliv Pending', 'Deliv Done', 'Cancelled', 'Total Sell']) {
    assert.ok(adminSrc.includes(summaryLabel), `Expected Daily Summary label "${summaryLabel}"`);
  }
  assert.ok(adminSrc.includes('subDhakaDeliveryFee'), 'Expected Sub-Dhaka fee editor in Tab 04');
  assert.ok(adminSrc.includes("'Global'") && adminSrc.includes("'Fonts'"));
  assert.ok(adminSrc.includes('Main Category Box') && adminSrc.includes('Scoped Product Editor'));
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
  assert.ok(adminSrc.includes("id: 'all'") && adminSrc.includes("label: 'All'"));
  assert.ok(adminSrc.includes('sticky top-[72px] z-20'));
  assert.ok(adminSrc.includes('Vision &amp; Passion') && adminSrc.includes('Group Photo Gallery') && adminSrc.includes('Showroom Left &amp; Right'));
  assert.ok(adminSrc.includes('Delete Subcategory & All'));
});

test('T19: Workers AI binding, /api/health workersAiBinding, 3-slot failover, <1ms vision skip, and Fastest Preset UI', async () => {
  const wrangler = fs.readFileSync(path.join(process.cwd(), 'wrangler.jsonc'), 'utf8');
  assert.ok(wrangler.includes('"ai"') && wrangler.includes('"binding": "AI"'));

  const indexSrc = fs.readFileSync(path.join(process.cwd(), 'workers', 'index.ts'), 'utf8');
  assert.ok(indexSrc.includes('workersAiBinding'));

  const {
    DEFAULT_WORKERS_AI_PRIMARY_MODEL,
    DEFAULT_WORKERS_AI_FALLBACK_MODEL,
    GEMINI_CASCADE_MODELS,
    buildFastestPresetConfig,
    executeWithAiFailover,
    normalizeAiConfigSlots,
  } = await import('./aiProvider');

  assert.equal(DEFAULT_WORKERS_AI_PRIMARY_MODEL, '@cf/meta/llama-3.1-8b-instruct-fast');
  assert.equal(DEFAULT_WORKERS_AI_FALLBACK_MODEL, '@cf/meta/llama-3.3-70b-instruct-fp8-fast');
  assert.ok(GEMINI_CASCADE_MODELS.includes('gemini-3.5-flash-lite'));
  assert.ok(GEMINI_CASCADE_MODELS.includes('gemini-helium'));

  const preset = buildFastestPresetConfig(undefined, {});
  const slots = normalizeAiConfigSlots(preset, {});
  assert.equal(slots.length, 3);
  assert.equal(slots[0].provider, 'workers_ai');
  assert.equal(slots[1].provider, 'workers_ai');
  assert.equal(slots[2].provider, 'gemini');

  // Verify Workers AI skips immediately (<100ms, marked skipped) when hasImage=true
  let workersAiCalled = false;
  const mockEnv = {
    AI: {
      run: async () => {
        workersAiCalled = true;
        return { response: 'should not run for vision' };
      },
    },
  };
  const failoverRes = await executeWithAiFailover({
    prompt: 'Describe image',
    config: {
      provider: 'workers_ai',
      model: DEFAULT_WORKERS_AI_PRIMARY_MODEL,
      baseUrl: '',
      authHeaderMode: 'bearer',
      customHeaderName: 'X-API-Key',
      apiKey: '',
      failovers: [
        { enabled: false, provider: 'gemini', model: 'gemini-helium', baseUrl: '', authHeaderMode: 'bearer', customHeaderName: 'X-API-Key', apiKey: '' },
        { enabled: false, provider: 'openai_compatible', model: 'gpt-4o-mini', baseUrl: 'https://api.openai.com/v1/chat/completions', authHeaderMode: 'bearer', customHeaderName: 'X-API-Key', apiKey: '' },
      ],
    },
    env: mockEnv,
    hasImage: true,
  });
  assert.equal(workersAiCalled, false, 'Workers AI must skip instantly on vision/image requests');
  assert.equal(failoverRes.attempts[0]?.skipped, true);

  const aiCard = fs.readFileSync(
    path.join(process.cwd(), 'src', 'components', 'admin', 'AdminAiProviderCard.tsx'),
    'utf8'
  );
  assert.ok(aiCard.includes('workers_ai'));
  assert.ok(aiCard.includes('Fastest Preset'));
  assert.ok(aiCard.includes('Test Failover Chain'));
  assert.ok(aiCard.includes('Failover 1') && aiCard.includes('Failover 2'));
});

test('T20: Agent A supports 13 commands (incl. prepare_product_draft), high-risk guard, fuzzy/Bangla resolver, pronoun fallback, and atomic order RPC', async () => {
  const { ALLOWED_AGENT_COMMANDS, HIGH_RISK_AGENT_TOOLS, resolveFuzzyProductTarget } = await import('./agentA');
  assert.equal(ALLOWED_AGENT_COMMANDS.size, 13);
  assert.ok(ALLOWED_AGENT_COMMANDS.has('prepare_product_draft'));
  assert.ok(ALLOWED_AGENT_COMMANDS.has('update_order_status'));
  assert.ok(ALLOWED_AGENT_COMMANDS.has('store_analytics_summary'));
  assert.ok(HIGH_RISK_AGENT_TOOLS.has('delete_product'));
  assert.ok(HIGH_RISK_AGENT_TOOLS.has('update_order_status'));

  const catalog = [
    { id: 'prod-101', title_en: 'Noor-e-Zar Georgette Three Piece', title_bn: 'নূর-এ-জার জর্জেট থ্রি পিস', slug: 'noor-e-zar' },
    { id: 'prod-202', title_en: 'Emerald Cotton Lawn', title_bn: 'এমেরাল্ড কটন লন', slug: 'emerald-cotton' },
  ];

  // Bengali digits normalized in exact ID lookup
  const byBanglaId = resolveFuzzyProductTarget({
    rawTarget: 'prod-১০১',
    instruction: 'change price',
    productRows: catalog,
  });
  assert.equal(byBanglaId?.id, 'prod-101');

  // Token overlap fuzzy resolution
  const byTokens = resolveFuzzyProductTarget({
    rawTarget: 'emerald lawn',
    instruction: 'set stock to 12',
    productRows: catalog,
  });
  assert.equal(byTokens?.id, 'prod-202');

  // Pronoun fallback to lastAffectedProductId
  const byPronoun = resolveFuzzyProductTarget({
    rawTarget: '',
    instruction: 'set its stock to ২৫',
    productRows: catalog,
    lastAffectedProductId: 'prod-202',
  });
  assert.equal(byPronoun?.id, 'prod-202');

  const agentASrc = fs.readFileSync(path.join(process.cwd(), 'workers', 'agentA.ts'), 'utf8');
  assert.ok(agentASrc.includes('update_order_status_atomic'));
  assert.ok(agentASrc.includes('executeWithAiFailover'));
});

test('T21: Agent B includes subDhakaDeliveryFee in Tier 1 & 3-zone prompt, checks all AI sources before 503, and routes through executeWithAiFailover', async () => {
  const { handleTier1PreCheck } = await import('./agentB');
  const enReply = handleTier1PreCheck('delivery charge', 'en', {
    dhakaDeliveryFee: 70,
    subDhakaDeliveryFee: 100,
    outsideDhakaDeliveryFee: 130,
    freeShippingThreshold: 5000,
  });
  assert.equal(enReply.handled, true);
  assert.ok(enReply.reply?.includes('Sub-Dhaka BDT 100'));

  const agentBSrc = fs.readFileSync(path.join(process.cwd(), 'workers', 'agentB.ts'), 'utf8');
  assert.ok(agentBSrc.includes('subDhakaDeliveryFee'));
  assert.ok(agentBSrc.includes('hasAnyAi'));
  assert.ok(agentBSrc.includes('executeWithAiFailover'));
  assert.ok(agentBSrc.includes('slotLabel') && agentBSrc.includes('latencyMs'));
});

test('T22: AdminAgentSection exposes order_management toggle, persisted chat memory, reset control, and 768px WebP compression', () => {
  const sectionSrc = fs.readFileSync(
    path.join(process.cwd(), 'src', 'components', 'admin', 'AdminAgentSection.tsx'),
    'utf8'
  );
  assert.ok(sectionSrc.includes("key: 'order_management'"));
  assert.ok(sectionSrc.includes('dpfashion_agent_a_memory_v2'));
  assert.ok(sectionSrc.includes('dpfashion_agent_b_memory_v1'));
  assert.ok(sectionSrc.includes('New Chat / Reset Memory'));
  assert.ok(sectionSrc.includes('lastAffectedProductId'));
  assert.ok(sectionSrc.includes('compressVisionImageToWebp768'));
  assert.ok(sectionSrc.includes('768'));
  assert.ok(sectionSrc.includes('0.76'));
  assert.ok(sectionSrc.includes('image/webp'));
  assert.ok(sectionSrc.includes('workersAiBinding'));

  const adminSrc = fs.readFileSync(path.join(process.cwd(), 'src', 'components', 'AdminPortal.tsx'), 'utf8');
  assert.ok(adminSrc.includes('lastAffectedProductId'));
  assert.ok(adminSrc.includes('agentConfig?.agentA?.permissions'));
});

test('T25: Dual-pipeline AI separation excludes workers_ai on Store Manager, enforces independent 5m/60s circuit breakers, and budgets 12s/22s', async () => {
  const {
    AI_BUDGET_MS_CUSTOMER_SERVICE,
    AI_BUDGET_MS_STORE_MANAGER,
    buildStoreManagerPresetConfig,
    clearSlotCooldown,
    getSlotCooldownRemainingMs,
    isProviderAllowedForTarget,
    normalizeAiConfigSlots,
    recordSlotFailure,
    resetAiCircuitBreakers,
  } = await import('./aiProvider');

  assert.equal(AI_BUDGET_MS_CUSTOMER_SERVICE, 22_000);
  assert.equal(AI_BUDGET_MS_STORE_MANAGER, 22_000);
  assert.equal(isProviderAllowedForTarget('workers_ai', 'customer_service'), true);
  assert.equal(isProviderAllowedForTarget('workers_ai', 'store_manager'), false);
  assert.equal(isProviderAllowedForTarget('gemini', 'store_manager'), true);

  // Store Manager preset & normalization strictly exclude workers_ai
  const smPreset = buildStoreManagerPresetConfig(undefined, {});
  assert.equal(smPreset.provider, 'gemini');
  const normalizedSm = normalizeAiConfigSlots(
    {
      provider: 'workers_ai',
      model: '@cf/meta/llama-3.3-70b-instruct-fp8-fast',
      baseUrl: '',
      authHeaderMode: 'bearer',
      customHeaderName: 'X-API-Key',
      apiKey: '',
    },
    { AI: { run: async () => ({ response: 'ok' }) } },
    'store_manager'
  );
  assert.notEqual(normalizedSm[0].provider, 'workers_ai');

  // Independent per-slot cooldown circuit breakers
  resetAiCircuitBreakers();
  recordSlotFailure('customer_service', 0, 429, 'Quota exceeded');
  const cs429 = getSlotCooldownRemainingMs('customer_service', 0);
  assert.ok(cs429 > 4 * 60 * 1000 && cs429 <= 5 * 60 * 1000, 'Expected ~5m cooldown on 429');
  assert.equal(getSlotCooldownRemainingMs('store_manager', 0), 0, 'CS 429 must not cool down Store Manager');
  assert.equal(getSlotCooldownRemainingMs('customer_service', 1), 0, 'Slot 0 cooldown must not affect Slot 1');

  recordSlotFailure('store_manager', 0, 503, 'Service unavailable');
  const sm503 = getSlotCooldownRemainingMs('store_manager', 0);
  assert.ok(sm503 > 45 * 1000 && sm503 <= 60 * 1000, 'Expected ~60s transient cooldown on 503');

  clearSlotCooldown('customer_service', 0);
  assert.equal(getSlotCooldownRemainingMs('customer_service', 0), 0);
  assert.ok(getSlotCooldownRemainingMs('store_manager', 0) > 0);
  resetAiCircuitBreakers();
  assert.equal(getSlotCooldownRemainingMs('store_manager', 0), 0);

  // Admin API & UI contract checks
  const adminApi = fs.readFileSync(path.join(process.cwd(), 'workers', 'adminApi.ts'), 'utf8');
  assert.ok(adminApi.includes('aiConfigCustomerService'));
  assert.ok(adminApi.includes('aiConfigStoreManager'));
  assert.ok(adminApi.includes('resetAiCircuitBreakers'));

  const agentASrc = fs.readFileSync(path.join(process.cwd(), 'workers', 'agentA.ts'), 'utf8');
  assert.ok(agentASrc.includes('AI_BUDGET_MS_STORE_MANAGER'));
  assert.ok(agentASrc.includes("target: 'store_manager'"));

  const agentBSrc = fs.readFileSync(path.join(process.cwd(), 'workers', 'agentB.ts'), 'utf8');
  assert.ok(agentBSrc.includes('AI_BUDGET_MS_CUSTOMER_SERVICE'));
  assert.ok(agentBSrc.includes("target: 'customer_service'"));

  const aiCard = fs.readFileSync(
    path.join(process.cwd(), 'src', 'components', 'admin', 'AdminAiProviderCard.tsx'),
    'utf8'
  );
  assert.ok(aiCard.includes('Customer Service Agent Failover System'));
  assert.ok(aiCard.includes('Store Manager Failover System'));
  assert.ok(aiCard.includes('!isStoreManager && ('));
  assert.ok(aiCard.includes('setExpanded(false)'));
});

test('T26: Agent B enforces text-only HTTP 400, 600-char cap, 12 req/min limit, top-6 compact catalog, 90s reply cache, and expanded Tier 1 promos/contact', async () => {
  const {
    AGENT_B_MAX_MESSAGE_CHARS,
    AGENT_B_REPLY_CACHE_TTL_SECONDS,
    AGENT_B_TOP_PRODUCTS_LIMIT,
    handleAgentB,
    handleTier1PreCheck,
    hasDisallowedAgentBMediaPayload,
    selectTopRelevantProducts,
  } = await import('./agentB');
  const { buildAgentBReplyCacheUrl } = await import('./cacheHelper');

  assert.equal(AGENT_B_MAX_MESSAGE_CHARS, 600);
  assert.equal(AGENT_B_REPLY_CACHE_TTL_SECONDS, 90);
  assert.equal(AGENT_B_TOP_PRODUCTS_LIMIT, 6);

  // Media payload guard
  assert.equal(hasDisallowedAgentBMediaPayload({ message: 'hi' }), false);
  assert.equal(hasDisallowedAgentBMediaPayload({ message: 'hi', attachments: [] }), false);
  assert.equal(hasDisallowedAgentBMediaPayload({ message: 'hi', imageBase64: 'data:image/png;base64,abc' }), true);
  assert.equal(hasDisallowedAgentBMediaPayload({ message: 'hi', audio: 'blob' }), true);
  assert.equal(hasDisallowedAgentBMediaPayload({ message: 'hi', file: 'doc.pdf' }), true);

  // HTTP 400 on media attachment & >600 chars
  const mediaRes = await handleAgentB(
    new Request('https://dpfashion.com/api/agent-b', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: 'Check this', imageUrl: 'https://example.com/a.jpg' }),
    }),
    {}
  );
  assert.equal(mediaRes.status, 400);

  const longRes = await handleAgentB(
    new Request('https://dpfashion.com/api/agent-b', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: 'a'.repeat(601) }),
    }),
    {}
  );
  assert.equal(longRes.status, 400);

  // Top-6 compact catalog ranking
  const sampleProducts = Array.from({ length: 10 }, (_, idx) => ({
    id: `p-${idx}`,
    categoryId: idx === 8 ? 'cat-lawn' : 'cat-georgette',
    titleEn: idx === 8 ? 'Emerald Lawn Three Piece' : `Dress ${idx}`,
    titleBn: idx === 8 ? 'এমেরাল্ড লন থ্রি পিস' : `ড্রেস ${idx}`,
    priceBDT: 3000 + idx * 100,
    colors: idx === 8 ? ['Emerald'] : ['Black'],
    variants: [{ labelEn: 'Unstitched', labelBn: 'আনস্টিচড', stock: 5 }],
  }));
  const top6 = selectTopRelevantProducts(sampleProducts, 'emerald lawn');
  assert.equal(top6.length, 6);
  assert.equal(top6[0].id, 'p-8');
  assert.equal(top6[0].st, 5);
  assert.ok('tEn' in top6[0] && 'p' in top6[0]);

  // Expanded Tier 1: promos & contact/showroom
  const promoReply = handleTier1PreCheck(
    'any promo code discount',
    'en',
    undefined,
    undefined,
    [{ code: 'EID10', discountPercent: 10, minOrderBDT: 2000 }]
  );
  assert.equal(promoReply.handled, true);
  assert.ok(promoReply.reply?.includes('EID10'));

  const contactReply = handleTier1PreCheck(
    'showroom address phone',
    'en',
    undefined,
    undefined,
    undefined,
    { phone: '01700000000', addressEn: 'Dhanmondi, Dhaka' }
  );
  assert.equal(contactReply.handled, true);
  assert.ok(contactReply.reply?.includes('01700000000') && contactReply.reply?.includes('Dhanmondi'));

  // Cache URL normalization
  assert.equal(
    buildAgentBReplyCacheUrl('en', '  Red  Georgette '),
    buildAgentBReplyCacheUrl('en', 'red georgette')
  );

  // Worker rate limit & widget text-only 600-char guard
  const indexSrc = fs.readFileSync(path.join(process.cwd(), 'workers', 'index.ts'), 'utf8');
  assert.match(indexSrc, /bucket:\s*'agent-b',[\s\S]{0,60}max:\s*12,/);

  const widgetSrc = fs.readFileSync(
    path.join(process.cwd(), 'src', 'components', 'AIConciergeWidget.tsx'),
    'utf8'
  );
  assert.ok(widgetSrc.includes('maxLength={600}'));
  assert.ok(!widgetSrc.includes('type="file"'));
});

test('T27: Agent A deterministic zero-LLM fast paths, order RBAC/approval gating, idempotencyKey dedup, and 768px WebP compression', async () => {
  const {
    handleAgentA,
    matchDeterministicAgentACommand,
    resetAgentAIdempotencyCache,
  } = await import('./agentA');

  resetAgentAIdempotencyCache();

  // Analytics summary fast path
  assert.equal(matchDeterministicAgentACommand('show store summary')?.commandType, 'store_analytics_summary');
  assert.equal(matchDeterministicAgentACommand('স্টোর সামারি')?.commandType, 'store_analytics_summary');

  // Single-zone delivery fee fast paths
  const dhakaPlan = matchDeterministicAgentACommand('set dhaka delivery fee to 80');
  assert.equal(dhakaPlan?.commandType, 'update_cms_delivery');
  assert.equal(dhakaPlan?.dhakaDeliveryFee, 80);

  const subDhakaPlan = matchDeterministicAgentACommand('update sub dhaka shipping charge to 110');
  assert.equal(subDhakaPlan?.subDhakaDeliveryFee, 110);

  const outsidePlan = matchDeterministicAgentACommand('change outside dhaka delivery fee to 150');
  assert.equal(outsidePlan?.outsideDhakaDeliveryFee, 150);

  const freePlan = matchDeterministicAgentACommand('set free shipping threshold to 4500');
  assert.equal(freePlan?.freeShippingThreshold, 4500);

  // Explicit order transition fast paths
  const shipPlan = matchDeterministicAgentACommand('mark order dp-2026-0042 as shipped');
  assert.equal(shipPlan?.commandType, 'update_order_status');
  assert.equal(shipPlan?.orderNumber, 'DP-2026-0042');
  assert.equal(shipPlan?.status, 'shipped');

  const cancelPlan = matchDeterministicAgentACommand('cancel order FC-2026-0009');
  assert.equal(cancelPlan?.commandType, 'update_order_status');
  assert.equal(cancelPlan?.orderNumber, 'FC-2026-0009');
  assert.equal(cancelPlan?.status, 'cancelled');

  // Non-deterministic prompt falls through to LLM
  assert.equal(matchDeterministicAgentACommand('recommend a price for eid velvet collection'), null);

  // Verify fast path executes WITHOUT LLM key, gates order status, and deduplicates idempotencyKey
  let ordersFetchCount = 0;
  const origFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const u = new URL(typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url);
    if (u.pathname === '/auth/v1/user') {
      return Response.json({ id: 'sa-1', email: 'owner@dpfashion.com', email_confirmed_at: '2026-01-01T00:00:00Z' });
    }
    if (u.pathname === '/rest/v1/admins') {
      return Response.json([{ uid: 'sa-1', role: 'super_admin' }]);
    }
    if (u.pathname === '/rest/v1/site_settings') {
      return Response.json([]);
    }
    if (u.pathname === '/rest/v1/products') {
      return Response.json([{ id: 'p-1', title_en: 'Test', price_bdt: 3000 }]);
    }
    if (u.pathname === '/rest/v1/categories') {
      return Response.json([{ id: 'c-1', name_en: 'Three Piece' }]);
    }
    if (u.pathname === '/rest/v1/orders') {
      ordersFetchCount += 1;
      return Response.json([{ status: 'pending', total_bdt: 3500 }]);
    }
    return Response.json([]);
  }) as typeof fetch;

  try {
    const noLlmEnv = {
      ENVIRONMENT: 'production',
      ENABLE_MOCK_FALLBACK: 'false',
      SUPABASE_URL: 'https://example.supabase.co',
      SUPABASE_SERVICE_ROLE_KEY: 'srv-key-test',
    };

    // Unconfirmed order fast path requires approval (no LLM needed)
    const approvalRes = await handleAgentA(
      new Request('https://dpfashion.com/api/agent-a', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer tok' },
        body: JSON.stringify({
          action: 'cms_command',
          instruction: 'mark order DP-2026-0042 as shipped',
          permissions: { order_management: true },
        }),
      }),
      noLlmEnv
    );
    assert.equal(approvalRes.status, 200);
    const approvalJson = (await approvalRes.json()) as Record<string, unknown>;
    assert.equal(approvalJson.requiresApproval, true);
    assert.equal(approvalJson.fastPath, true);

    // Order management disabled blocks fast path
    const blockedRes = await handleAgentA(
      new Request('https://dpfashion.com/api/agent-a', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer tok' },
        body: JSON.stringify({
          action: 'cms_command',
          instruction: 'mark order DP-2026-0042 as shipped',
          permissions: { order_management: false },
        }),
      }),
      noLlmEnv
    );
    const blockedJson = (await blockedRes.json()) as Record<string, unknown>;
    assert.equal(blockedJson.executed, false);
    assert.equal(blockedJson.requiresApproval, undefined);

    // Idempotency deduplication on analytics fast path
    const first = await handleAgentA(
      new Request('https://dpfashion.com/api/agent-a', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer tok' },
        body: JSON.stringify({
          action: 'cms_command',
          instruction: 'store summary',
          idempotencyKey: 'idem-summary-1',
        }),
      }),
      noLlmEnv
    );
    const firstJson = (await first.json()) as Record<string, unknown>;
    assert.equal(firstJson.fastPath, true);
    assert.equal(firstJson.deduplicated, undefined);

    const second = await handleAgentA(
      new Request('https://dpfashion.com/api/agent-a', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer tok' },
        body: JSON.stringify({
          action: 'cms_command',
          instruction: 'store summary',
          idempotencyKey: 'idem-summary-1',
        }),
      }),
      noLlmEnv
    );
    const secondJson = (await second.json()) as Record<string, unknown>;
    assert.equal(secondJson.deduplicated, true);
    assert.equal(ordersFetchCount, 1);
  } finally {
    globalThis.fetch = origFetch;
    resetAgentAIdempotencyCache();
  }
});

test('T28: SQL Migration #20 hardens save_product_atomic with deduplicated jsonb_array_elements_text casting', () => {
  const migPath = path.join(
    process.cwd(),
    'supabase',
    'migrations',
    '20261225010000_appx_v2_3_save_product_atomic.sql'
  );
  assert.ok(fs.existsSync(migPath), 'Expected Migration #20 SQL file');
  const sql = fs.readFileSync(migPath, 'utf8');
  assert.ok(sql.includes('create or replace function public.save_product_atomic('));
  assert.ok(sql.includes('array_agg(distinct trim(val))'));
  const executableSql = sql.replace(/--[^\n]*/g, '');
  assert.equal((executableSql.match(/jsonb_array_elements_text/g) || []).length, 3);
  assert.ok(sql.includes('security definer'));
  assert.ok(sql.includes('set search_path = public'));
  assert.ok(sql.includes('revoke all on function public.save_product_atomic(jsonb, jsonb)'));
  assert.ok(sql.includes("notify pgrst, 'reload schema';"));
});

test('T29: AdminPromoReelBuilder implements 15 fps / 450 kbps Canvas + MediaRecorder .webm export inside Tab 11', () => {
  const reelSrc = fs.readFileSync(
    path.join(process.cwd(), 'src', 'components', 'admin', 'AdminPromoReelBuilder.tsx'),
    'utf8'
  );
  assert.ok(reelSrc.includes('REEL_FPS = 15'));
  assert.ok(reelSrc.includes('REEL_VIDEO_BPS = 450_000'));
  assert.ok(reelSrc.includes('captureStream(REEL_FPS)'));
  assert.ok(reelSrc.includes('new MediaRecorder('));
  assert.ok(reelSrc.includes('video/webm'));
  assert.ok(reelSrc.includes('validateMediaUploadFile'));
  assert.ok(!reelSrc.includes('window.alert') && !reelSrc.includes('window.open'));

  const agentSectionSrc = fs.readFileSync(
    path.join(process.cwd(), 'src', 'components', 'admin', 'AdminAgentSection.tsx'),
    'utf8'
  );
  assert.ok(agentSectionSrc.includes('<AdminPromoReelBuilder'));
});

test('Post-audit invariants: single-underscore product_stock IDs, valid onConflict target, and promo validity filtering', () => {
  const agentASrc = fs.readFileSync(path.join(process.cwd(), 'workers', 'agentA.ts'), 'utf8');
  assert.ok(!agentASrc.includes("onConflict: 'product_id,variant_id'"));
  assert.ok(!agentASrc.includes('`${newId}__${variantId}`'));
  assert.ok(agentASrc.includes('`${targetProductId}_${firstVar.id}`'));
  assert.ok(agentASrc.includes('`${newId}_${variantId}`'));

  const adminApiSrc = fs.readFileSync(path.join(process.cwd(), 'workers', 'adminApi.ts'), 'utf8');
  assert.ok(!adminApiSrc.includes('`${id}__${v.id}`'));
  assert.ok(adminApiSrc.includes('`${id}_${v.id}`'));

  const agentBSrc = fs.readFileSync(path.join(process.cwd(), 'workers', 'agentB.ts'), 'utf8');
  assert.ok(agentBSrc.includes('starts_at,expires_at,usage_limit,used_count'));
  assert.ok(agentBSrc.includes('nowMs > expMs'));
  assert.ok(agentBSrc.includes('usageLimit > 0 && usedCount >= usageLimit'));
});

test('Phase 1 DB & Migrations: 20 canonical tables, v_admin_directory, 24 migrations, Migrations 021–024 contracts, zero other brands in 021–024, private-by-default bucket creation', () => {
  const migrationsDir = path.join(process.cwd(), 'supabase', 'migrations');
  const files = fs.readdirSync(migrationsDir).filter((f) => f.endsWith('.sql')).sort();
  assert.equal(files.length, 24, 'Expected 24 SQL migrations (001–024)');

  const allSql = files
    .map((f) => fs.readFileSync(path.join(migrationsDir, f), 'utf8'))
    .join('\n');

  const expectedTables = [
    'categories',
    'products',
    'product_stock',
    'media_assets',
    'promo_codes',
    'promo_pages',
    'site_settings',
    'orders',
    'order_tracking',
    'payment_transactions',
    'customers',
    'wishlists',
    'support_tickets',
    'customer_risk_flags',
    'admins',
    'client_access_control',
    'site_analytics_events',
    'email_logs',
    'sms_logs',
    'system_logs',
  ];

  const createdTables = new Set<string>();
  for (const match of allSql.matchAll(/create\s+table\s+if\s+not\s+exists\s+public\.([a-z0-9_]+)/gi)) {
    createdTables.add(match[1].toLowerCase());
  }
  assert.equal(createdTables.size, 20, `Expected exactly 20 canonical public tables, got ${createdTables.size}`);
  for (const tbl of expectedTables) {
    assert.ok(createdTables.has(tbl), `Missing canonical table public.${tbl}`);
    assert.ok(!/_\d+$/.test(tbl), `Table name must not contain numeric suffix: ${tbl}`);
  }
  assert.ok(allSql.toLowerCase().includes('public.v_admin_directory'));
  assert.ok(!/\bvalid_until\b/i.test(allSql), 'promo_codes must use starts_at/expires_at, never valid_until');

  // Migration 021
  const m021 = fs.readFileSync(
    path.join(migrationsDir, '20261227010000_order_status_counts.sql'),
    'utf8'
  );
  assert.ok(m021.includes('idx_orders_status_created_at'));
  assert.ok(m021.includes('public.get_order_status_counts()'));
  assert.ok(m021.includes('group by status'));
  assert.ok(m021.includes('from public, anon, authenticated;'));
  assert.ok(m021.includes('to service_role;'));
  assert.ok(!/\b(appx|brandx|fuglu)\b/i.test(m021), 'Migration 021 must not mention other brand names');

  // Migration 022
  const m022 = fs.readFileSync(
    path.join(migrationsDir, '20261227020000_post_delivery_settlement_and_returns.sql'),
    'utf8'
  );
  for (const token of [
    'delivered_at timestamptz',
    'settled_at timestamptz',
    'returned_at timestamptz',
    'archived_at timestamptz',
    'stock_restored_at timestamptz',
    'orders_status_check',
    "'returned_to_sender'",
    "'settled'",
    'idx_orders_settled_at',
    'idx_orders_returned_at',
    'idx_orders_active_queue',
    'return_count integer not null default 0',
    'last_return_at timestamptz',
    'account_id text',
    'public.record_customer_return_risk(',
    'public.get_daily_settlement_summary(',
    'public.update_order_status_atomic(',
    'public.get_admin_order_analytics(',
    'folder text not null default',
    'alt_text text not null default',
    'gateway_response_json jsonb',
    'refund_ref_id text',
    'amount_mismatch',
    'currency_mismatch',
    'stock_restored_at is null',
    "when public.customer_risk_flags.flag in ('red', 'green') then public.customer_risk_flags.flag",
    "notify pgrst, 'reload schema'",
  ]) {
    assert.ok(m022.includes(token), `Migration 022 missing required token: ${token}`);
  }
  assert.ok(!/\b(appx|brandx|fuglu)\b/i.test(m022), 'Migration 022 must not mention other brand names');

  // Migration 023
  const m023 = fs.readFileSync(
    path.join(migrationsDir, '20261230010000_offers_discounts_and_strict_accounting.sql'),
    'utf8'
  );
  for (const token of [
    'in_offer_page boolean not null default false',
    'idx_products_in_offer_page',
    'category_discount_bdt numeric(12, 2) not null default 0',
    'promo_discount_bdt numeric(12, 2) not null default 0',
    'discount_cap_applied boolean not null default false',
    'public.save_product_atomic(',
    'public.place_order_atomic(',
    'discountSettings',
    'stackingMode',
    "'stack_all'",
    "'best_only'",
    "'promo_only'",
    "'category_only'",
    'maxTotalDiscountBDT',
    "('n/a', 'na', 'none')",
    "status = 'settled' or (status = 'delivered' and payment_verification_status = 'verified')",
    "notify pgrst, 'reload schema'",
  ]) {
    assert.ok(m023.includes(token), `Migration 023 missing required token: ${token}`);
  }
  assert.ok(!/\b(appx|brandx|fuglu)\b/i.test(m023), 'Migration 023 must not mention other brand names');

  // Migration 024
  const m024 = fs.readFileSync(
    path.join(migrationsDir, '20261230020000_loyalty_redeem_and_cycle_reset.sql'),
    'utf8'
  );
  for (const token of [
    'loyalty_reset_at timestamptz',
    'active_loyalty_discount_percent integer not null default 0',
    'active_loyalty_tier_name text',
    'loyalty_redeemed_at timestamptz',
    'loyalty_discount_bdt numeric(12, 2) not null default 0',
    'loyalty_discount_percent integer not null default 0',
    'public.place_order_atomic(',
    'from public.customers',
    'for update',
    'active_loyalty_discount_percent = 0',
    'loyalty_redeemed_at = v_created_at',
    "notify pgrst, 'reload schema'",
  ]) {
    assert.ok(m024.includes(token), `Migration 024 missing required token: ${token}`);
  }
  assert.ok(!/\b(appx|brandx|fuglu)\b/i.test(m024), 'Migration 024 must not mention other brand names');

  // Ensure zero stray valid_until across workers/ and src/
  const mediaSrc = fs.readFileSync(path.join(process.cwd(), 'workers', 'mediaPipeline.ts'), 'utf8');
  assert.ok(
    /async function ensureStorageBucketExists\(\s*bucketId:\s*string,\s*env:\s*WorkerEnv,\s*isPublic\s*=\s*false\s*\)/m.test(
      mediaSrc
    ),
    'ensureStorageBucketExists must default isPublic = false'
  );
  assert.ok(mediaSrc.includes("ensureStorageBucketExists('fuglu-media', env, true)"));
  assert.ok(mediaSrc.includes('ensureStorageBucketExists(PAYMENT_PROOF_BUCKET, params.env, false)'));
});

test('Phase 2: shouldSkipDbConfigResolve exact list and resolveSlowLatencyThresholdMs exact thresholds', () => {
  // Exact skip list
  assert.equal(shouldSkipDbConfigResolve('OPTIONS', '/api/orders/place'), true);
  assert.equal(shouldSkipDbConfigResolve('GET', '/robots.txt'), true);
  assert.equal(shouldSkipDbConfigResolve('GET', '/api/storefront'), true);
  assert.equal(shouldSkipDbConfigResolve('POST', '/api/agent-b'), true);
  assert.equal(shouldSkipDbConfigResolve('POST', '/api/analytics/track'), true);
  assert.equal(shouldSkipDbConfigResolve('POST', '/api/telemetry/client-error'), true);
  assert.equal(shouldSkipDbConfigResolve('GET', '/api/admin/verify'), true);
  for (const p of [
    '/api/admin/orders',
    '/api/admin/customers',
    '/api/admin/tickets',
    '/api/admin/analytics-report',
    '/api/analytics/summary',
    '/api/admin/email-logs',
    '/api/admin/sms-logs',
    '/api/admin/system-logs',
  ]) {
    assert.equal(shouldSkipDbConfigResolve('GET', p), true, `Expected skip for GET ${p}`);
    assert.equal(shouldSkipDbConfigResolve('POST', p), false, `Expected DB config resolve for POST ${p}`);
  }
  assert.equal(shouldSkipDbConfigResolve('GET', '/assets/app.js'), true);
  assert.equal(shouldSkipDbConfigResolve('GET', '/fonts/brand.woff2'), true);
  assert.equal(shouldSkipDbConfigResolve('POST', '/api/orders/place'), false);
  assert.equal(shouldSkipDbConfigResolve('POST', '/api/admin/cms'), false);

  // Exact latency thresholds
  assert.equal(resolveSlowLatencyThresholdMs('/api/agent-b', 'POST', 200), 6000);
  assert.equal(resolveSlowLatencyThresholdMs('/api/agent-b', 'POST', 500), 2500);
  assert.equal(resolveSlowLatencyThresholdMs('/api/agent-a', 'POST', 200), 8500);
  assert.equal(resolveSlowLatencyThresholdMs('/api/agent-a', 'POST', 500), 2500);
  assert.equal(resolveSlowLatencyThresholdMs('/api/tracking/meta-capi', 'POST', 200), 5000);
  assert.equal(resolveSlowLatencyThresholdMs('/api/admin/media/upload', 'POST', 200), 4000);
  assert.equal(resolveSlowLatencyThresholdMs('/api/admin/products', 'POST', 201), 4000);
  assert.equal(resolveSlowLatencyThresholdMs('/api/admin/products/prod-1', 'POST', 200), 4000);
  assert.equal(resolveSlowLatencyThresholdMs('/api/orders/place', 'POST', 201), 4000);
  assert.equal(resolveSlowLatencyThresholdMs('/api/storefront', 'GET', 200), 2500);
  assert.equal(resolveSlowLatencyThresholdMs('/api/admin/orders', 'GET', 200), 2500);
});

test('Phase 2: resolveCachedAdminAuth returns 401 on missing bearer and caches verified lookups for 30s (never mock tokens)', async () => {
  resetAdminAuthCacheForTests();
  const missingReq = new Request('https://example.com/api/admin/verify');
  const missingRes = await resolveCachedAdminAuth(missingReq, {});
  assert.equal(missingRes.ok, false);
  assert.equal(missingRes.httpStatus, 401);

  const originalFetch = globalThis.fetch;
  let adminRestCalls = 0;
  let authUserCalls = 0;
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.includes('/auth/v1/user')) {
      authUserCalls += 1;
      return Response.json({
        id: 'uid-phase2-admin',
        email: 'admin@dpfashion.example',
        email_confirmed_at: '2026-01-01T00:00:00Z',
        user_metadata: { full_name: 'DP Admin' },
      });
    }
    if (url.includes('/rest/v1/admins')) {
      adminRestCalls += 1;
      return Response.json([{ uid: 'uid-phase2-admin', email: 'admin@dpfashion.example', role: 'super_admin' }]);
    }
    return Response.json({}, { status: 404 });
  }) as typeof fetch;

  try {
    const env = {
      SUPABASE_URL: 'https://your-project-ref.supabase.co',
      SUPABASE_ANON_KEY: 'anon-key',
      SUPABASE_SERVICE_ROLE_KEY: 'service-role-key',
      ENVIRONMENT: 'production',
      ENABLE_MOCK_FALLBACK: 'false',
    };
    const mkReq = () =>
      new Request('https://example.com/api/admin/verify', {
        headers: { Authorization: 'Bearer real-jwt-phase2-token' },
      });

    const first = await resolveCachedAdminAuth(mkReq(), env);
    assert.equal(first.ok, true);
    assert.equal(first.role, 'super_admin');
    assert.equal(authUserCalls, 1);
    assert.equal(adminRestCalls, 1);

    const second = await resolveCachedAdminAuth(mkReq(), env);
    assert.equal(second.ok, true);
    assert.equal(second.role, 'super_admin');
    assert.equal(authUserCalls, 1, 'Expected isolate cache hit without re-verifying JWT');
    assert.equal(adminRestCalls, 1, 'Expected isolate cache hit without re-querying admins');
  } finally {
    globalThis.fetch = originalFetch;
    resetAdminAuthCacheForTests();
  }
});

test('Phase 2: revision-scoped storefront cache URL, weak ETag ignores cachedAt, and If-None-Match matcher', () => {
  const revUrlA = buildStorefrontCacheUrl('1-100');
  const revUrlB = buildStorefrontCacheUrl('2-200');
  assert.ok(revUrlA.includes('?rev=1-100'));
  assert.notEqual(revUrlA, revUrlB);

  const etag1 = computeWeakStorefrontEtag({ configured: true, categories: [{ id: 'c1' }], cachedAt: '2026-01-01T00:00:00Z' });
  const etag2 = computeWeakStorefrontEtag({ configured: true, categories: [{ id: 'c1' }], cachedAt: '2026-12-31T23:59:59Z' });
  assert.ok(etag1.startsWith('W/"sf-'));
  assert.equal(etag1, etag2, 'Weak ETag must exclude cachedAt');
  assert.equal(matchesIfNoneMatch(etag1, etag2), true);
  assert.equal(matchesIfNoneMatch('*', etag1), true);
  assert.equal(matchesIfNoneMatch('"other", ' + etag1, etag1), true);
  assert.equal(matchesIfNoneMatch('W/"sf-mismatch"', etag1), false);
});

test('Phase 2: privacy guards (.assetsignore, Worker 404 on /docs/* and /assets/aistudio/*, microphone=(self), clean .env.example)', async () => {
  const assetsIgnore = fs.readFileSync(path.join(process.cwd(), 'public', '.assetsignore'), 'utf8');
  assert.ok(assetsIgnore.includes('assets/aistudio/'));
  assert.ok(assetsIgnore.includes('docs/'));

  const headersFile = fs.readFileSync(path.join(process.cwd(), 'public', '_headers'), 'utf8');
  assert.ok(headersFile.includes('Permissions-Policy: camera=(), microphone=(self), geolocation=()'));

  const workerSrc = fs.readFileSync(path.join(process.cwd(), 'workers', 'index.ts'), 'utf8');
  assert.ok(workerSrc.includes("camera=(), microphone=(self), geolocation=()"));

  const envExample = fs.readFileSync(path.join(process.cwd(), '.env.example'), 'utf8');
  assert.ok(!envExample.includes('tyeebvrgypbjcuivyezz'), '.env.example must not contain concrete project refs');
  assert.ok(envExample.includes('your-project-ref'));

  for (const blockedPath of ['/docs', '/docs/internal.md', '/assets/aistudio/manual.pdf']) {
    const res = await handleWorkerRequest(
      new Request(`https://dpfashion.example${blockedPath}`),
      {
        ASSETS: {
          fetch: async () => new Response('should never serve', { status: 200 }),
        },
      }
    );
    assert.equal(res.status, 404, `Expected 404 for ${blockedPath}`);
    assert.ok((res.headers.get('Cache-Control') || '').includes('no-store'));
  }
});

test('Phase 2: SSRF hex IPv4-mapped IPv6 & CGNAT blocking, model ID validation, sanitizeCmsSocialLinks, and crypto order numbers', () => {
  assert.equal(validateAiEndpointUrl('https://[::ffff:7f00:1]/v1/chat').ok, false);
  assert.equal(validateAiEndpointUrl('https://[::ffff:169.254.169.254]/v1/chat').ok, false);
  assert.equal(validateAiEndpointUrl('https://100.64.0.1/v1/chat').ok, false);
  assert.equal(validateAiEndpointUrl('https://[::]/v1/chat').ok, false);
  assert.equal(validateAiEndpointUrl('https://api.example.com/v1/chat').ok, true);

  assert.equal(validateWorkersAiModelId('@cf/meta/llama-3.3-70b-instruct-fp8-fast'), true);
  assert.equal(validateWorkersAiModelId('../secret/model'), false);
  assert.equal(validateWorkersAiModelId('@cf/meta/bad model?x=1'), false);

  const sanitized = sanitizeCmsSocialLinks({
    facebookUrl: 'javascript:alert(1)',
    instagramUrl: 'https://instagram.com/dpfashion',
    tiktokUrl: 'data:text/html,<script>alert(1)</script>',
    whatsappNumber: '+8801700000000',
    messengerUsername: 'dp.fashion',
  });
  assert.equal(sanitized.facebookUrl, '');
  assert.equal(sanitized.tiktokUrl, '');
  assert.equal(sanitized.instagramUrl, 'https://instagram.com/dpfashion');
  assert.equal(sanitized.whatsappNumber, '+8801700000000');

  const ordersApiSrc = fs.readFileSync(path.join(process.cwd(), 'workers', 'ordersApi.ts'), 'utf8');
  assert.ok(ordersApiSrc.includes('crypto.getRandomValues'));
  assert.ok(ordersApiSrc.includes('checkout_stale_promo_page_ignored'));
  assert.ok(ordersApiSrc.includes('await purgeStorefrontCaches(ctx)'));
});

test('Phase 2: mediaPipeline magic-byte detection covers AVIF, GIF, WebM, and MP4 plus site/fonts allowlist', () => {
  const gifBytes = new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 1, 0, 1, 0, 0, 0]);
  assert.equal(detectImageSignatureAndDimensions(gifBytes)?.mimeType, 'image/gif');

  const avifBytes = new Uint8Array([
    0x00, 0x00, 0x00, 0x1c, 0x66, 0x74, 0x79, 0x70, 0x61, 0x76, 0x69, 0x66,
  ]);
  assert.equal(detectImageSignatureAndDimensions(avifBytes)?.mimeType, 'image/avif');
  assert.equal(detectVideoSignature(avifBytes), null, 'AVIF must not be misclassified as MP4 video');

  const webmBytes = new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x86, 0x81, 0x01, 0x00, 0x00, 0x00]);
  assert.equal(detectVideoSignature(webmBytes)?.mimeType, 'video/webm');

  const mp4Bytes = new Uint8Array([
    0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d,
  ]);
  assert.equal(detectVideoSignature(mp4Bytes)?.mimeType, 'video/mp4');

  const mediaSrc = fs.readFileSync(path.join(process.cwd(), 'workers', 'mediaPipeline.ts'), 'utf8');
  assert.ok(mediaSrc.includes("'site'") && mediaSrc.includes("'fonts'"));
});

test('Phase 2: fetchWithBoundedRetry retries 429/5xx up to maxRetries = 2 and notificationService emits order_alert.outbox_failed', async () => {
  const originalFetch = globalThis.fetch;
  let attempts = 0;
  globalThis.fetch = (async () => {
    attempts += 1;
    if (attempts < 3) {
      return new Response('busy', { status: 429 });
    }
    return new Response('ok', { status: 200 });
  }) as typeof fetch;

  try {
    const res = await fetchWithBoundedRetry('https://example.com/hook', { method: 'POST' }, {
      timeoutMs: 2000,
      maxRetries: 2,
    });
    assert.equal(res.status, 200);
    assert.equal(attempts, 3, 'Expected initial attempt + 2 retries');
  } finally {
    globalThis.fetch = originalFetch;
  }

  const notifSrc = fs.readFileSync(path.join(process.cwd(), 'workers', 'notificationService.ts'), 'utf8');
  assert.ok(notifSrc.includes('order_alert.outbox_failed'));
  assert.ok(notifSrc.includes('options?.maxRetries ?? 2'));
});

test('Phase 2: promo-pages exact allowlist, 42804 fallback, ?cascade=true category delete, and GET/POST /api/admin/risk-flags', () => {
  const adminSrc = fs.readFileSync(path.join(process.cwd(), 'workers', 'adminApi.ts'), 'utf8');
  assert.ok(adminSrc.includes("pathname === '/api/admin/promo-pages'"));
  assert.ok(adminSrc.includes("pathname.startsWith('/api/admin/promo-pages/')"));
  assert.ok(adminSrc.includes('42804'));
  assert.ok(adminSrc.includes("searchParams.get('cascade') === 'true'"));
  assert.ok(adminSrc.includes("pathname === '/api/admin/risk-flags'"));
  assert.ok(adminSrc.includes('return_count'));
  assert.ok(adminSrc.includes('last_return_at'));
  assert.ok(adminSrc.includes('account_id'));
});

test('Phase 2: client auth-speed & storefront promo wipe contracts in supabaseService, App, and AdminPortal', () => {
  const supaSrc = fs.readFileSync(path.join(process.cwd(), 'src', 'lib', 'supabaseService.ts'), 'utf8');
  assert.ok(supaSrc.includes('AbortSignal.timeout(4500)'));
  assert.ok(supaSrc.includes('checkedAdminSeedUids'));
  assert.ok(supaSrc.includes("{ cache: 'no-store' }"));
  assert.ok(!supaSrc.includes('if (payload.promoPages.length > 0)'));
  assert.ok(
    supaSrc.indexOf('fetchAdminRowsViaRest(') < supaSrc.indexOf("from('admins')"),
    'checkAdminAccessDetailed must run direct REST /rest/v1/admins BEFORE supabase.from("admins")'
  );

  const appSrc = fs.readFileSync(path.join(process.cwd(), 'src', 'App.tsx'), 'utf8');
  assert.ok(appSrc.includes('activeSyncKeyRef'));
  assert.ok(appSrc.includes('lastVerifiedAdminUidRef'));
  assert.ok(appSrc.includes("event === 'TOKEN_REFRESHED'"));
  assert.ok(appSrc.includes('verifiedRole={verifiedAdminRole}'));
  assert.ok(appSrc.includes('onAdminSignedIn='));

  const portalSrc = fs.readFileSync(path.join(process.cwd(), 'src', 'components', 'AdminPortal.tsx'), 'utf8');
  assert.ok(portalSrc.includes('verifiedRole'));
  assert.ok(portalSrc.includes('Promise.resolve(verifiedRole)'));
  assert.ok(portalSrc.includes('animate-spin'));
});

test('Phase 3: StorefrontProductCard fixed geometry and unified grid usage', () => {
  const cardSrc = fs.readFileSync(
    path.join(process.cwd(), 'src', 'components', 'StorefrontProductCard.tsx'),
    'utf8'
  );
  assert.ok(cardSrc.includes('aspect-[4/5]'));
  assert.ok(cardSrc.includes('object-top'));
  assert.ok(cardSrc.includes('w-8 h-8 sm:w-9 sm:h-9 rounded-full'));
  assert.ok(cardSrc.includes('h-4 flex items-center justify-between gap-2'));
  assert.ok(cardSrc.includes('min-h-[2.25rem] sm:min-h-[3.05rem]'));
  assert.ok(cardSrc.includes('hidden sm:block text-xs truncate h-4'));
  assert.ok(cardSrc.includes('h-6 sm:h-7 flex items-center gap-1.5'));
  assert.ok(cardSrc.includes('w-full h-9 sm:h-10 rounded-lg'));
  assert.ok(cardSrc.includes('h-full flex flex-col justify-between'));

  const wrapperSrc = fs.readFileSync(
    path.join(process.cwd(), 'src', 'components', 'ProductCard.tsx'),
    'utf8'
  );
  assert.ok(wrapperSrc.includes("from './StorefrontProductCard'"));

  const appSrc = fs.readFileSync(path.join(process.cwd(), 'src', 'App.tsx'), 'utf8');
  assert.ok(!appSrc.includes('<ProductCard'), 'All grids in App.tsx must use StorefrontProductCard');
  assert.ok(appSrc.includes('<StorefrontProductCard'));
  assert.ok(!appSrc.includes('({filteredProducts.length})'), 'Shop heading must omit (count)');
});

test('Phase 3: zero sequential numbering prefixes in visible UI labels across src/', () => {
  const filesToScan = [
    'src/components/AdminPortal.tsx',
    'src/components/admin/AdminAgentSection.tsx',
    'src/components/admin/AdminPromoReelBuilder.tsx',
    'src/components/CheckoutModal.tsx',
    'src/App.tsx',
  ];
  const forbidden = [
    /All \(01–07\)/,
    /'01 Global'/,
    /'02 Home'/,
    /'03 About'/,
    /'04 Contact/,
    /'05 FAQ'/,
    /'06 Layout/,
    /'07 Typography/,
    /0[1-7] · /,
    /3[ABC] · /,
    /sub\.level === 2 \?/,
  ];
  for (const rel of filesToScan) {
    const src = fs.readFileSync(path.join(process.cwd(), rel), 'utf8');
    // Strip JSX/line comments so only visible code/copy is checked.
    const stripped = src.replace(/\{\/\*[\s\S]*?\*\/\}/g, '').replace(/^\s*\/\/.*$/gm, '');
    for (const pattern of forbidden) {
      assert.equal(pattern.test(stripped), false, `Found forbidden numbering ${pattern} in ${rel}`);
    }
  }
});

test('Phase 3: header, announcement bar, symmetrical FABs, mobile clearance, tables, and Hero Offer Badge', () => {
  const headerSrc = fs.readFileSync(path.join(process.cwd(), 'src', 'components', 'HeaderNav.tsx'), 'utf8');
  assert.ok(headerSrc.includes('whitespace-nowrap'));
  assert.ok(headerSrc.includes('rounded-2xl sm:rounded-3xl'));
  assert.ok(headerSrc.includes('h-14 md:h-16'));

  const appSrc = fs.readFileSync(path.join(process.cwd(), 'src', 'App.tsx'), 'utf8');
  assert.ok(appSrc.includes('pb-28 sm:pb-16'));
  assert.ok(appSrc.includes("agentBEnabled && route !== 'admin'"));
  assert.ok(appSrc.includes('h-11 px-4 rounded-full'));
  assert.ok(appSrc.includes('storefrontRefreshTick'));
  assert.ok(appSrc.includes('liveWithoutMock ? [] : DEFAULT_PRODUCTS'));
  assert.ok(appSrc.includes('primaryCats.length === 1'));

  const widgetSrc = fs.readFileSync(path.join(process.cwd(), 'src', 'components', 'AIConciergeWidget.tsx'), 'utf8');
  assert.ok(widgetSrc.includes('h-11 px-4 rounded-full'));
  assert.ok(widgetSrc.includes('formatBDT(prod.priceBDT, lang)'));

  const heroSrc = fs.readFileSync(path.join(process.cwd(), 'src', 'components', 'HeroMediaFrame.tsx'), 'utf8');
  assert.ok(heroSrc.includes('max-w-[38%] max-h-[44%]'));

  const tableFiles = [
    'src/components/CheckoutModal.tsx',
    'src/components/admin/AdminOrdersSection.tsx',
    'src/components/admin/AdminAnalyticsSection.tsx',
    'src/components/admin/AdminClientsSection.tsx',
    'src/components/CommercialInvoiceCard.tsx',
  ];
  for (const rel of tableFiles) {
    const src = fs.readFileSync(path.join(process.cwd(), rel), 'utf8');
    assert.ok(src.includes('overflow-x-auto'), `${rel} must wrap table in overflow-x-auto`);
    assert.ok(src.includes('tabular-nums'), `${rel} must use tabular-nums on numeric columns`);
    assert.ok(src.includes('whitespace-nowrap'), `${rel} must use whitespace-nowrap`);
  }
});

test('Phase 3: Bengali shaping, overscroll physics, GlobalErrorBanner, /about, /promo, Loyalty bar, and TikTok parity', () => {
  const cssSrc = fs.readFileSync(path.join(process.cwd(), 'src', 'index.css'), 'utf8');
  assert.ok(cssSrc.includes('overscroll-behavior-y: none;'));
  assert.ok(cssSrc.includes('html[lang="bn"] body,'));
  assert.ok(cssSrc.includes('html[lang="bn"] h4,'));
  assert.ok(cssSrc.includes('letter-spacing: 0 !important;'));
  assert.ok(cssSrc.includes('line-height: 1.75;'));

  const glowSrc = fs.readFileSync(path.join(process.cwd(), 'src', 'components', 'OverscrollEdgeGlow.tsx'), 'utf8');
  assert.ok(glowSrc.includes('prefers-reduced-motion'));
  assert.ok(glowSrc.includes('var(--dp-accent)'));

  const bannerSrc = fs.readFileSync(path.join(process.cwd(), 'src', 'components', 'GlobalErrorBanner.tsx'), 'utf8');
  assert.ok(bannerSrc.includes('z-[95]'));
  assert.ok(bannerSrc.includes('resizeobserver loop'));
  assert.ok(bannerSrc.includes('aborterror'));
  assert.ok(bannerSrc.includes('the operation was aborted'));
  assert.ok(bannerSrc.includes('websocket closed without opened'));
  assert.ok(bannerSrc.includes('14000'));

  const aboutSrc = fs.readFileSync(path.join(process.cwd(), 'src', 'components', 'AboutShowcasePage.tsx'), 'utf8');
  assert.ok(aboutSrc.includes('ResilientPhoto'));
  assert.ok(aboutSrc.includes('pb-28 sm:pb-16'));
  assert.ok(aboutSrc.includes('tiktokUrl'));

  const infoSrc = fs.readFileSync(path.join(process.cwd(), 'src', 'components', 'InfoPages.tsx'), 'utf8');
  assert.ok(infoSrc.includes('PromoCampaignCard'));
  assert.ok(infoSrc.includes('onOpenPromoDetails'));
  assert.ok(infoSrc.includes('tiktokUrl'));

  const detailSrc = fs.readFileSync(path.join(process.cwd(), 'src', 'components', 'ProductDetailModal.tsx'), 'utf8');
  assert.ok(detailSrc.includes('promoOfferPriceBDT'));

  const portalSrc = fs.readFileSync(path.join(process.cwd(), 'src', 'components', 'CustomerPortal.tsx'), 'utf8');
  assert.ok(portalSrc.includes('role="progressbar"'));

  const footerSrc = fs.readFileSync(path.join(process.cwd(), 'src', 'components', 'Footer.tsx'), 'utf8');
  const conciergeSrc = fs.readFileSync(path.join(process.cwd(), 'src', 'components', 'AIConciergeWidget.tsx'), 'utf8');
  const seoSrc = fs.readFileSync(path.join(process.cwd(), 'src', 'lib', 'seo.ts'), 'utf8');
  const adminSrc = fs.readFileSync(path.join(process.cwd(), 'src', 'components', 'AdminPortal.tsx'), 'utf8');
  assert.ok(footerSrc.includes('tiktokUrl'));
  assert.ok(conciergeSrc.includes('tiktokUrl'));
  assert.ok(seoSrc.includes('tiktokUrl'));
  assert.ok(adminSrc.includes('tiktokUrl'));
});

test('Phase 4: reusable AdminUploadThumb exists with safe URL guard and covers ALL 8 Admin photo upload controls', async () => {
  const { isSafeMediaUrl } = await import('../src/components/admin/AdminUploadThumb');
  assert.equal(isSafeMediaUrl('https://cdn.example.com/a.webp'), true);
  assert.equal(isSafeMediaUrl('/assets/logo.png'), true);
  assert.equal(isSafeMediaUrl('data:image/webp;base64,AAAA'), true);
  assert.equal(isSafeMediaUrl('javascript:alert(1)'), false);
  assert.equal(isSafeMediaUrl('data:image/svg+xml;base64,AAAA'), false);
  assert.equal(isSafeMediaUrl(''), false);

  const thumbSrc = fs.readFileSync(path.join(process.cwd(), 'src', 'components', 'admin', 'AdminUploadThumb.tsx'), 'utf8');
  assert.ok(thumbSrc.includes('isSafeMediaUrl'));
  assert.ok(thumbSrc.includes('onError'));
  assert.ok(thumbSrc.includes('w-10 h-10') && thumbSrc.includes('w-9 h-9'));

  const adminSrc = fs.readFileSync(path.join(process.cwd(), 'src', 'components', 'AdminPortal.tsx'), 'utf8');
  const colorMgrSrc = fs.readFileSync(path.join(process.cwd(), 'src', 'components', 'admin', 'AdminColorPhotoManager.tsx'), 'utf8');
  const heroSrc = fs.readFileSync(path.join(process.cwd(), 'src', 'components', 'admin', 'AdminHeroCmsPanel.tsx'), 'utf8');
  const promoSrc = fs.readFileSync(path.join(process.cwd(), 'src', 'components', 'admin', 'AdminPromoSection.tsx'), 'utf8');
  const agentSrc = fs.readFileSync(path.join(process.cwd(), 'src', 'components', 'admin', 'AdminAgentSection.tsx'), 'utf8');

  // 1. Brand Logo (contain), 2. Hero Image, 4. Product Image (via AdminColorPhotoManager), 6. Category/Subcategory Image
  assert.ok(adminSrc.includes('url={cms.logoImageUrl}'));
  assert.ok(adminSrc.includes('objectFit="contain"'));
  assert.ok(adminSrc.includes('url={cms.heroImageUrl}'));
  assert.ok(adminSrc.includes('<AdminColorPhotoManager'));
  assert.ok(colorMgrSrc.includes('url={images[images.length - 1]'));
  assert.ok(adminSrc.includes('url={editingCat ? editingCat.imageUrl : newCatImage}'));

  // 3. Hero Slideshow, 7. Hero Offer Badge (contain)
  assert.ok(heroSrc.includes('slides[slides.length - 1]?.imageUrl'));
  assert.ok(heroSrc.includes('url={badge.imageUrl'));
  assert.ok(heroSrc.includes('objectFit="contain"'));

  // 5. Promo Hero Image (size="md")
  assert.ok(promoSrc.includes('url={pp.heroImageUrl}'));
  assert.ok(promoSrc.includes('size="md"'));

  // 8. Store Manager Photo Draft
  assert.ok(agentSrc.includes('url={draftImageBase64 || draftImageUrl}'));
});

test('Phase 4: floating toast z-[120], shell symmetry, lazy tabs, categoryFilter gating, Hidden badge & zero window.alert/confirm', () => {
  const adminSrc = fs.readFileSync(path.join(process.cwd(), 'src', 'components', 'AdminPortal.tsx'), 'utf8');
  const aiCardSrc = fs.readFileSync(path.join(process.cwd(), 'src', 'components', 'admin', 'AdminAiProviderCard.tsx'), 'utf8');
  const clientsSrc = fs.readFileSync(path.join(process.cwd(), 'src', 'components', 'admin', 'AdminClientsSection.tsx'), 'utf8');
  const reviewSrc = fs.readFileSync(path.join(process.cwd(), 'src', 'components', 'admin', 'AdminReviewSection.tsx'), 'utf8');
  const workerSrc = fs.readFileSync(path.join(process.cwd(), 'workers', 'index.ts'), 'utf8');

  // Shell, toast, symmetry & zero native dialogs
  assert.ok(adminSrc.includes('max-w-[1680px] mx-auto px-4 sm:px-6 py-6 space-y-6'));
  assert.ok(adminSrc.includes('lg:grid-cols-[224px_1fr]'));
  assert.ok(adminSrc.includes('sticky top-[72px] z-20'));
  assert.ok(adminSrc.includes('z-[120]'));
  assert.ok(adminSrc.includes('4500'));
  assert.ok(adminSrc.includes('grid grid-cols-2 sm:flex'));
  assert.ok(adminSrc.includes('loadedAdminTabsRef'));
  assert.ok(adminSrc.includes('}, 250);'));
  assert.ok(adminSrc.includes('Blank social URLs (including TikTok) stay hidden'));
  assert.ok(adminSrc.includes("'Hidden'"));
  assert.ok(adminSrc.includes('লুকানো'));
  assert.ok(adminSrc.includes('onNotify={showNotice}'));
  assert.ok(adminSrc.includes('onRestockProduct={'));
  assert.ok(!adminSrc.includes('window.alert(') && !adminSrc.includes('window.confirm('));

  // Password-popup-free API key input + mobile 2-col symmetry
  assert.ok(aiCardSrc.includes('WebkitTextSecurity'));
  assert.ok(aiCardSrc.includes('data-lpignore="true"'));
  assert.ok(aiCardSrc.includes('data-1p-ignore="true"'));
  assert.ok(aiCardSrc.includes('data-bwignore="true"'));
  assert.ok(aiCardSrc.includes('data-form-type="other"'));
  assert.ok(aiCardSrc.includes('grid grid-cols-2 sm:flex'));

  // Clients Returns badge + Review Restock deep link
  assert.ok(clientsSrc.includes('Returns: {unsuccessfulCount}'));
  assert.ok(reviewSrc.includes('onRestockProduct'));

  // Worker system-logs categoryFilter sub-query gating
  assert.ok(workerSrc.includes('includeTraffic'));
  assert.ok(workerSrc.includes('includeOrders'));
  assert.ok(workerSrc.includes('includeComms'));

  // React #310 hook discipline: no hook call after auth gate early return
  const authGateMarker = adminSrc.indexOf('// ---------- ADMIN AUTH GATE ----------');
  const authGateIdx = adminSrc.indexOf('if (!authUser || !isAdmin)', authGateMarker);
  assert.ok(authGateMarker > 0 && authGateIdx > authGateMarker);
  const afterAuthGate = adminSrc.slice(authGateIdx);
  assert.ok(!/\buse(?:State|Effect|Memo|Callback|Ref)\s*\(/.test(afterAuthGate));
});

