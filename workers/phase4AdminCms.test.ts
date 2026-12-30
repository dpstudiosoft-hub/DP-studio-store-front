import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const read = (rel: string) => fs.readFileSync(path.join(process.cwd(), rel), 'utf8');

test('Phase 4: All 13 exact Admin tabs exist with exact super_admin gating and zero 01-13 prefixes', () => {
  const portal = read('src/components/AdminPortal.tsx');
  const expectedIds = [
    'orders',
    'review',
    'analytics',
    'cms',
    'catalog',
    'promo',
    'clients',
    'payments',
    'tracking',
    'seo',
    'admins',
    'ai',
    'logs',
  ];
  for (const id of expectedIds) {
    assert.ok(portal.includes(`id: '${id}'`), `Missing Admin tab id '${id}'`);
  }
  const superOnlyIds = ['payments', 'tracking', 'seo', 'admins', 'ai', 'logs'];
  for (const id of superOnlyIds) {
    const idx = portal.indexOf(`id: '${id}'`);
    assert.ok(idx > -1);
    const slice = portal.slice(idx, idx + 320);
    assert.ok(slice.includes('superAdminOnly: true'), `Tab '${id}' must be superAdminOnly: true`);
  }
  // Zero 01-13 sequential prefixes on tab labels
  const navStart = portal.indexOf("id: 'orders'");
  const navEnd = portal.indexOf("const visibleTabs", navStart);
  const navBlock = portal.slice(navStart, navEnd);
  assert.equal(/['"](?:0[1-9]|1[0-3])\s*[.·-]/.test(navBlock), false, 'Tab labels must not contain 01-13 prefixes');
});

test('Phase 4: All 8 inline AdminUploadThumb previews exist at exact upload controls', () => {
  const portal = read('src/components/AdminPortal.tsx');
  const hero = read('src/components/admin/AdminHeroCmsPanel.tsx');
  const colorMgr = read('src/components/admin/AdminColorPhotoManager.tsx');
  const promo = read('src/components/admin/AdminPromoSection.tsx');
  const agent = read('src/components/admin/AdminAgentSection.tsx');

  // (1) Brand Logo (objectFit="contain")
  assert.ok(portal.includes('url={cms.logoImageUrl}') && portal.includes('objectFit="contain"'));
  // (2) Hero Image
  assert.ok(portal.includes('url={cms.heroImageUrl}'));
  // (3) Hero Slideshow
  assert.ok(hero.includes('url={slides.length > 0 ? slides[slides.length - 1]?.imageUrl : \'\'}'));
  // (4) Product Image
  assert.ok(colorMgr.includes('<AdminUploadThumb') && colorMgr.includes('url={images[images.length - 1] || \'\'}'));
  // (5) Promo Hero Image (size="md")
  assert.ok(promo.includes('<AdminUploadThumb') && promo.includes('size="md"'));
  // (6) Category / Subcategory Image
  assert.ok(portal.includes('url={editingCat ? editingCat.imageUrl : newCatImage}'));
  // (7) Hero Offer Badge (objectFit="contain")
  assert.ok(hero.includes('url={badge.imageUrl || \'\'}') && hero.includes('objectFit="contain"'));
  // (8) Store Manager Photo Draft
  assert.ok(agent.includes('url={draftImageBase64 || draftImageUrl}'));
});

test('Phase 4: CSS hover scoping, pendingOrderCuteHop ordering, frosted-glass-float toast, and 4000ms CSV revoke', () => {
  const css = read('src/index.css');
  const hoverIdx = css.indexOf('button.dp-tactile-panel:hover');
  const hopIdx = css.indexOf('@keyframes pendingOrderCuteHop');
  const pulseIdx = css.indexOf('.atelier-panel.order-alert-card-pulse');
  assert.ok(hoverIdx > -1 && hopIdx > hoverIdx, 'pendingOrderCuteHop must sit after hover rules');
  assert.ok(pulseIdx > hopIdx && css.includes('!important'), 'order-alert-card-pulse must use !important override');
  assert.ok(css.includes('button.atelier-panel:active'), 'Container panel active transform must be scoped to button/a');
  assert.ok(css.includes('.frosted-glass-float'), 'Missing frosted-glass-float toast class');

  const csv = read('src/lib/csvExport.ts');
  assert.ok(csv.includes('window.setTimeout(() => URL.revokeObjectURL(url), 4000)'), 'CSV URL revoke must be delayed 4000ms');

  const portal = read('src/components/AdminPortal.tsx');
  assert.ok(portal.includes('max-w-[380px]') && portal.includes('z-[120]') && portal.includes('frosted-glass-float'));
  assert.ok(portal.includes('order-alert-card-pulse') && portal.includes('pt-3 overflow-visible'));
});

test('Phase 4: Product color-photo manager, inOfferPage, Category Discounts, Loyalty Settings, and System Logs upgrades', () => {
  const portal = read('src/components/AdminPortal.tsx');
  assert.ok(portal.includes('AdminColorPhotoManager'));
  assert.ok(portal.includes('prodInOfferPage') && portal.includes('inOfferPage: prodInOfferPage'));
  assert.ok(portal.includes('Include in Offers Page'));

  const colorMgr = read('src/components/admin/AdminColorPhotoManager.tsx');
  assert.ok(colorMgr.includes('isColorNotApplicable') && colorMgr.includes('Edit Color'));
  assert.ok(colorMgr.includes('onVariantsChange'));

  const disc = read('src/components/admin/AdminCategoryDiscountsCard.tsx');
  for (const mode of ['best_only', 'stack', 'category_only', 'promo_only']) {
    assert.ok(disc.includes(mode), `Missing stacking mode '${mode}'`);
  }
  assert.ok(disc.includes('maxTotalDiscountBDT') && disc.includes('applyCategoryToOfferItems') && disc.includes('allowPromoOnOfferItems'));

  const loyalty = read('src/components/admin/AdminLoyaltySettingsCard.tsx');
  assert.ok(loyalty.includes('minSpendBDT') && loyalty.includes('discountPercent'));
  assert.ok(loyalty.includes('moveTier') && loyalty.includes('addTier'));

  const promo = read('src/components/admin/AdminPromoSection.tsx');
  assert.ok(promo.includes('AdminCategoryDiscountsCard') && promo.includes('AdminLoyaltySettingsCard'));

  const logs = read('src/components/admin/AdminSystemLogsSection.tsx');
  assert.ok(logs.includes('requestIdRef') && logs.includes('createPortal') && logs.includes('z-[110]'));
  assert.ok(logs.includes('Clear Logs') && logs.includes('onNotify'));
});

test('Phase 4: Turn 38/39 AI Hub, Full-Width Studio, locked DraftReviewModal (motion/react), and zero window.alert/confirm', () => {
  const agent = read('src/components/admin/AdminAgentSection.tsx');
  assert.ok(agent.includes("aiViewMode === 'hub'") && agent.includes("aiViewMode === 'studio'"));
  assert.ok(agent.includes('Talk to Store Manager') && agent.includes('Create Video / Reel'));
  assert.ok(agent.includes('Customer Service Test & Permissions'));
  assert.ok(agent.includes('Go to Saved Product →'));
  assert.ok(agent.includes('dpfashion_agent_a_memory_v2') && agent.includes('dpfashion_agent_a_active_draft_v1'));
  assert.ok(agent.includes('DraftReviewModal'));
  assert.equal(/Developer Mode|developer_mode/i.test(agent), false, 'AI Hub must not show a Developer button');

  const modal = read('src/components/admin/DraftReviewModal.tsx');
  assert.ok(modal.includes("from 'motion/react'"), 'DraftReviewModal must import from motion/react');
  assert.equal(modal.includes('framer-motion'), false, 'Never import framer-motion');
  assert.ok(modal.includes('backdrop-blur-md') && modal.includes('buildValidVariantSku'));
  assert.ok(modal.includes('undoStack') && modal.includes('redoStack'));

  // Zero window.alert / window.confirm across AdminPortal and admin/*
  const adminDir = path.join(process.cwd(), 'src', 'components', 'admin');
  const files = ['src/components/AdminPortal.tsx', ...fs.readdirSync(adminDir).map((f) => path.join('src/components/admin', f))];
  for (const file of files) {
    if (!file.endsWith('.tsx') && !file.endsWith('.ts')) continue;
    const src = read(file);
    assert.equal(/\bwindow\.(alert|confirm)\s*\(/.test(src), false, `Forbidden window.alert/confirm in ${file}`);
  }
});
