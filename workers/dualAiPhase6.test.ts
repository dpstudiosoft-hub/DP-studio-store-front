import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import {
  AI_BUDGET_MS_CUSTOMER_SERVICE,
  AI_BUDGET_MS_STORE_MANAGER,
  AI_SLOT0_8B_PING_TIMEOUT_MS,
  AI_SLOT0_8B_TIMEOUT_MS,
  AI_SLOT1_70B_TIMEOUT_MS,
  DEFAULT_WORKERS_AI_70B_MODEL,
  DEFAULT_WORKERS_AI_8B_MODEL,
  buildFastestPresetConfig,
  buildStoreManagerPresetConfig,
  callWorkersAi,
  executeWithAiFailover,
  extractGeminiFinishReason,
  extractGeminiResponseText,
  getAiConfigCacheEpoch,
  invalidateAiConfigCache,
  isWorkersAiQuotaCooldownActive,
  loadStoredDualAiConfigs,
  normalizeAiConfigSlots,
  parseAgentJsonPayload,
  recordWorkersAiQuotaExhausted,
  repairTruncatedJson,
  resetAiCircuitBreakers,
  resetMockPreviewDualAiConfigs,
  resetWorkersAiQuotaCooldown,
} from './aiProvider';
import {
  AGENT_A_MAX_MEMORY_CHARS,
  AGENT_A_MAX_MEMORY_MESSAGES,
  COMPACT_JSON_RETRY_INSTRUCTION,
  DEFAULT_CS_DAILY_CHAT_LIMIT,
  STORE_MANAGER_APPROVAL_COMMANDS,
  buildBaseSlug,
  formatAgentAiFailureMessage,
  formatAgentConversationMemory,
  formatSlugConflictMessage,
  handleAgentA,
  insertCategoryWithSlugSafety,
  insertProductWithSlugSafety,
  isUniqueSlugViolation,
  resolveDeterministicStoreManagerPlan,
  resolvePermissionDenial,
  resolveUniqueProductSlug,
} from './agentA';
import {
  AGENT_B_MAX_MEMORY_CHARS,
  AGENT_B_MAX_MEMORY_MESSAGES,
  formatAgentBConversationMemory,
  formatCompactCatalogLines,
  handleAgentB,
  handleTier1PreCheck,
  parseCustomerServiceAiOutput,
  selectRelevantProductsForQuery,
} from './agentB';
import { buildAgentBReplyCacheUrl } from './cacheHelper';
import { handleAdminMutationOrQuery } from './adminApi';
import { resetAdminAuthCacheForTests } from './supabaseAuth';
import { sanitizeAssistantReply } from '../src/components/AIConciergeWidget';
import { DEFAULT_AGENT_CONFIG } from '../src/lib/defaultSeed';

function createMockSupabaseFetch(options?: {
  slugExistsFn?: (slug: string) => boolean;
  onInsertProduct?: (row: Record<string, unknown>, attempt: number) => Response;
  onInsertCategory?: (row: Record<string, unknown>, attempt: number) => Response;
  onInsertStock?: (row: Record<string, unknown>) => Response;
  deletedUrls?: string[];
  adminIntegrationsValue?: Record<string, unknown>;
  onPersistSiteSettings?: (body: Record<string, unknown>) => void;
}) {
  let productInsertAttempt = 0;
  let categoryInsertAttempt = 0;
  return async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const rawUrl = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const method = (
      init?.method || (typeof input !== 'string' && !(input instanceof URL) ? input.method : 'GET')
    ).toUpperCase();

    if (rawUrl.includes('/auth/v1/user')) {
      return new Response(
        JSON.stringify({
          id: '00000000-0000-4000-8000-000000000001',
          email: 'owner@dpfashion.com',
          email_confirmed_at: '2026-01-01T00:00:00Z',
        }),
        { status: 200 }
      );
    }

    if (rawUrl.includes('/rest/v1/admins')) {
      return new Response(
        JSON.stringify([
          { uid: '00000000-0000-4000-8000-000000000001', email: 'owner@dpfashion.com', role: 'super_admin' },
        ]),
        { status: 200 }
      );
    }

    if (rawUrl.includes('/rest/v1/products')) {
      if (method === 'GET' && rawUrl.includes('slug=eq.')) {
        const slugMatch = rawUrl.match(/slug=eq\.([^&]+)/);
        const candidateSlug = slugMatch ? decodeURIComponent(slugMatch[1]) : '';
        const exists = options?.slugExistsFn ? options.slugExistsFn(candidateSlug) : false;
        return new Response(JSON.stringify(exists ? [{ id: 'existing-prod-1' }] : []), { status: 200 });
      }
      if (method === 'POST' && options?.onInsertProduct) {
        productInsertAttempt += 1;
        const body = JSON.parse(String(init?.body || '{}')) as Record<string, unknown>;
        return options.onInsertProduct(body, productInsertAttempt);
      }
      if (method === 'DELETE') {
        options?.deletedUrls?.push(rawUrl);
        return new Response(JSON.stringify([]), { status: 200 });
      }
      return new Response(JSON.stringify([]), { status: 200 });
    }

    if (rawUrl.includes('/rest/v1/categories')) {
      if (method === 'GET' && rawUrl.includes('slug=eq.')) {
        const slugMatch = rawUrl.match(/slug=eq\.([^&]+)/);
        const candidateSlug = slugMatch ? decodeURIComponent(slugMatch[1]) : '';
        const exists = options?.slugExistsFn ? options.slugExistsFn(candidateSlug) : false;
        return new Response(JSON.stringify(exists ? [{ id: 'existing-cat-1' }] : []), { status: 200 });
      }
      if (method === 'POST' && options?.onInsertCategory) {
        categoryInsertAttempt += 1;
        const body = JSON.parse(String(init?.body || '{}')) as Record<string, unknown>;
        return options.onInsertCategory(body, categoryInsertAttempt);
      }
      return new Response(JSON.stringify([]), { status: 200 });
    }

    if (rawUrl.includes('/rest/v1/product_stock')) {
      if (method === 'POST' && options?.onInsertStock) {
        const body = JSON.parse(String(init?.body || '{}')) as Record<string, unknown>;
        return options.onInsertStock(body);
      }
      if (method === 'DELETE') {
        options?.deletedUrls?.push(rawUrl);
        return new Response(JSON.stringify([]), { status: 200 });
      }
      return new Response(JSON.stringify([]), { status: 200 });
    }

    if (rawUrl.includes('/rest/v1/site_settings')) {
      if (method === 'GET' && rawUrl.includes('key=eq.admin_integrations')) {
        return new Response(
          JSON.stringify(
            options?.adminIntegrationsValue ? [{ value: options.adminIntegrationsValue }] : []
          ),
          { status: 200 }
        );
      }
      if (method === 'POST') {
        const body = JSON.parse(String(init?.body || '{}')) as Record<string, unknown>;
        options?.onPersistSiteSettings?.(body);
        return new Response(JSON.stringify([body]), { status: 201 });
      }
      return new Response(JSON.stringify([]), { status: 200 });
    }

    return new Response(JSON.stringify([]), { status: 200 });
  };
}

test('Phase 6 Item 1: Strict dual-pipeline separation (Store Manager excludes workers_ai; CS defaults to 8B -> 70B -> Gemini; legacy flat aiConfig never hijacks)', async () => {
  assert.equal(AI_BUDGET_MS_CUSTOMER_SERVICE, 22_000);
  assert.equal(AI_BUDGET_MS_STORE_MANAGER, 22_000);

  const preset = buildFastestPresetConfig(
    [
      {
        enabled: true,
        provider: 'workers_ai',
        model: DEFAULT_WORKERS_AI_70B_MODEL,
        baseUrl: '',
        authHeaderMode: 'bearer',
        customHeaderName: 'X-API-Key',
        apiKey: '',
      },
      {
        enabled: true,
        provider: 'gemini',
        model: 'gemini-helium',
        baseUrl: '',
        authHeaderMode: 'bearer',
        customHeaderName: 'X-API-Key',
        apiKey: 'AIzaTestCarriedGeminiKey1234',
      },
      {
        enabled: false,
        provider: 'openai_compatible',
        model: 'gpt-4o-mini',
        baseUrl: 'https://api.openai.com/v1/chat/completions',
        authHeaderMode: 'bearer',
        customHeaderName: 'X-API-Key',
        apiKey: '',
      },
    ],
    {}
  );
  const csSlots = normalizeAiConfigSlots(preset, {}, 'customer_service');
  assert.equal(csSlots[0].provider, 'workers_ai');
  assert.equal(csSlots[0].model, DEFAULT_WORKERS_AI_8B_MODEL);
  assert.equal(csSlots[1].provider, 'workers_ai');
  assert.equal(csSlots[1].model, DEFAULT_WORKERS_AI_70B_MODEL);
  assert.equal(csSlots[2].provider, 'gemini');
  assert.equal(csSlots[2].apiKey, 'AIzaTestCarriedGeminiKey1234');

  // Store Manager buildStoreManagerPresetConfig excludes workers_ai
  const smPreset = buildStoreManagerPresetConfig(undefined, {});
  const smSlots = normalizeAiConfigSlots(smPreset, {}, 'store_manager');
  assert.ok(smSlots.every((s) => s.provider !== 'workers_ai'));

  // /api/admin/ai-config rejects workers_ai on store_manager across save_slot, test_slot, and batch slots
  const mockEnv = { SUPABASE_URL: 'https://example.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'srv-key' };
  const origFetch = globalThis.fetch;
  resetAdminAuthCacheForTests();
  globalThis.fetch = createMockSupabaseFetch() as typeof fetch;
  try {
    invalidateAiConfigCache();
    for (const payload of [
      { target: 'store_manager', action: 'save_slot', slotIndex: 0, provider: 'workers_ai' },
      { target: 'store_manager', action: 'test_slot', testConfig: { slotIndex: 0, provider: 'workers_ai' } },
      { target: 'store_manager', slots: [{ provider: 'workers_ai', model: DEFAULT_WORKERS_AI_8B_MODEL }] },
    ]) {
      const res = await handleAdminMutationOrQuery(
        new Request('https://dpfashion.com/api/admin/ai-config', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: 'Bearer tok' },
          body: JSON.stringify(payload),
        }),
        mockEnv
      );
      assert.ok(res);
      assert.equal(res.status, 400);
    }

    // Legacy flat aiConfig NEVER hijacks aiConfigCustomerService / aiConfigStoreManager once dual keys exist
    const epochBefore = getAiConfigCacheEpoch();
    invalidateAiConfigCache();
    assert.ok(getAiConfigCacheEpoch() > epochBefore);
    globalThis.fetch = createMockSupabaseFetch({
      adminIntegrationsValue: {
        aiConfig: {
          provider: 'openai_compatible',
          model: 'legacy-hijack',
          baseUrl: 'https://api.openai.com/v1/chat/completions',
          apiKey: 'sk-old',
        },
        aiConfigCustomerService: { provider: 'workers_ai', model: DEFAULT_WORKERS_AI_8B_MODEL },
      },
    }) as typeof fetch;
    const loaded = await loadStoredDualAiConfigs(mockEnv, { bypassCache: true });
    assert.equal(loaded.customerService?.model, DEFAULT_WORKERS_AI_8B_MODEL);
    assert.equal(loaded.storeManager, null);
  } finally {
    globalThis.fetch = origFetch;
    resetAdminAuthCacheForTests();
  }
});

test('Phase 6 Item 2: 0ms 429 bypass, zero duplicate 70B calls, 6s/8s slot caps inside 22s, and useJsonMode: false on Workers AI', async () => {
  resetAiCircuitBreakers();
  resetWorkersAiQuotaCooldown();

  assert.equal(AI_SLOT0_8B_TIMEOUT_MS, 6_000);
  assert.equal(AI_SLOT0_8B_PING_TIMEOUT_MS, 6_500);
  assert.equal(AI_SLOT1_70B_TIMEOUT_MS, 8_000);

  // Verify callWorkersAi never passes response_format json_object (useJsonMode: false by default)
  const capturedPayloads: Array<Record<string, unknown>> = [];
  await callWorkersAi({
    model: DEFAULT_WORKERS_AI_8B_MODEL,
    prompt: 'Hello',
    disableInternalFallback: true,
    useJsonMode: false,
    env: {
      AI: {
        run: async (_m: string, payload: Record<string, unknown>) => {
          capturedPayloads.push(payload);
          return { response: 'DP Fashion is live!' };
        },
      },
    },
  });
  assert.equal(capturedPayloads.length, 1);
  assert.equal('response_format' in capturedPayloads[0], false);

  // Zero duplicate 70B calls when Slot 0 (8B) and Slot 1 (70B) are both enabled Workers AI slots
  const runModels: string[] = [];
  await executeWithAiFailover({
    prompt: 'Tell me prices',
    target: 'customer_service',
    budgetMs: 22_000,
    config: buildFastestPresetConfig(undefined, {}),
    env: {
      AI: {
        run: async (model: string) => {
          runModels.push(model);
          throw new Error('upstream transient error');
        },
      },
    },
  });
  assert.deepEqual(
    runModels,
    [DEFAULT_WORKERS_AI_8B_MODEL, DEFAULT_WORKERS_AI_70B_MODEL],
    '70B model must run ONCE, never duplicated via inner fallback'
  );

  // Account-wide 429 daily Neuron quota cooldown gives 0ms bypass inside loop
  resetAiCircuitBreakers();
  resetWorkersAiQuotaCooldown();
  recordWorkersAiQuotaExhausted();
  assert.equal(isWorkersAiQuotaCooldownActive(), true);

  let aiCallsAfter429 = 0;
  const origFetch = globalThis.fetch;
  globalThis.fetch = (async () =>
    new Response(
      JSON.stringify({
        candidates: [{ finishReason: 'STOP', content: { parts: [{ text: '{"reply":"From Gemini fast failover"}' }] } }],
      }),
      { status: 200 }
    )) as typeof fetch;
  try {
    const failoverRes = await executeWithAiFailover({
      prompt: 'test',
      target: 'customer_service',
      budgetMs: 22_000,
      config: buildFastestPresetConfig(
        [
          {
            enabled: true,
            provider: 'workers_ai',
            model: DEFAULT_WORKERS_AI_8B_MODEL,
            baseUrl: '',
            authHeaderMode: 'bearer',
            customHeaderName: 'X-API-Key',
            apiKey: '',
          },
          {
            enabled: true,
            provider: 'workers_ai',
            model: DEFAULT_WORKERS_AI_70B_MODEL,
            baseUrl: '',
            authHeaderMode: 'bearer',
            customHeaderName: 'X-API-Key',
            apiKey: '',
          },
          {
            enabled: true,
            provider: 'gemini',
            model: 'gemini-helium',
            baseUrl: '',
            authHeaderMode: 'bearer',
            customHeaderName: 'X-API-Key',
            apiKey: 'AIzaMockGemini123',
          },
        ],
        {}
      ),
      env: {
        AI: {
          run: async () => {
            aiCallsAfter429 += 1;
            return { response: 'should be skipped at 0ms' };
          },
        },
      },
    });
    assert.equal(aiCallsAfter429, 0);
    assert.equal(failoverRes.ok, true);
    assert.equal(failoverRes.provider, 'gemini');
    assert.equal(failoverRes.attempts[0]?.skipped, true);
    assert.equal(failoverRes.attempts[1]?.skipped, true);
  } finally {
    globalThis.fetch = origFetch;
    resetWorkersAiQuotaCooldown();
    resetAiCircuitBreakers();
  }
});

test('Phase 6 Item 3: Store Manager JSON truncation repair, 2200/2048 budgets, EN/BN failure formatting, and zero-LLM fast paths', () => {
  const agentASrc = fs.readFileSync(path.join(process.cwd(), 'workers', 'agentA.ts'), 'utf8');
  assert.ok(agentASrc.includes('maxOutputTokens: 2200'));
  assert.ok(agentASrc.includes('maxOutputTokens: 2048'));
  assert.ok(agentASrc.includes(COMPACT_JSON_RETRY_INSTRUCTION));

  // Unclosed ```json markdown fence + truncated string + dangling key + trailing comma
  const truncated1 = '```json\n{"commandType":"update_seo","titleEn":"Emerald Velvet","tags":["festive","unclosed';
  const repaired1 = repairTruncatedJson(truncated1);
  const parsed1 = parseAgentJsonPayload(truncated1);
  assert.ok(repaired1.endsWith('}'));
  assert.ok(parsed1);
  assert.equal(parsed1.commandType, 'update_seo');
  assert.equal(parsed1.titleEn, 'Emerald Velvet');

  // Truncated with dangling odd backslash at end of string
  const truncated2 = '{"seoTitle":"Noor-e-Zar Collection\\';
  const parsed2 = parseAgentJsonPayload(truncated2);
  assert.ok(parsed2);
  assert.equal(parsed2.seoTitle, 'Noor-e-Zar Collection');

  // Truncated with dangling key & trailing colon
  const truncated3 = '{"seoTitle":"Noor-e-Zar Collection","seoDescription":';
  const parsed3 = parseAgentJsonPayload(truncated3);
  assert.ok(parsed3);
  assert.equal(parsed3.seoTitle, 'Noor-e-Zar Collection');

  // Extractors skip thought parts cleanly
  const gemPayload = {
    candidates: [
      {
        finishReason: 'MAX_TOKENS',
        content: {
          parts: [
            { text: 'internal reasoning...', thought: true },
            { text: '{"commandType":"answer_only"}' },
          ],
        },
      },
    ],
  };
  assert.equal(extractGeminiFinishReason(gemPayload), 'MAX_TOKENS');
  assert.equal(extractGeminiResponseText(gemPayload), '{"commandType":"answer_only"}');

  // Clean EN/BN failure messages
  const enErr = formatAgentAiFailureMessage('Request timed out', 'en');
  const bnErr = formatAgentAiFailureMessage('429 rate limit', 'bn');
  assert.ok(enErr.includes('timed out'));
  assert.ok(bnErr.includes('লোড বেশি') || bnErr.includes('AI'));

  // Zero-LLM fast path parser
  const subDhaka = resolveDeterministicStoreManagerPlan('set sub dhaka delivery fee to 110');
  assert.equal(subDhaka?.commandType, 'update_cms_delivery');
  assert.equal(subDhaka?.subDhakaDeliveryFee, 110);
});

test('Phase 6 Item 4: Customer Service text-only HTTP 400, Tier 1 ?-only reply, top-6 compact lines, and zero raw JSON leaks', async () => {
  // Audio payload rejected with HTTP 400
  const audioRes = await handleAgentB(
    new Request('https://dpfashion.com/api/agent-b', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: 'voice note', audioBase64: 'data:audio/webm;base64,abc' }),
    }),
    {}
  );
  assert.equal(audioRes.status, 400);

  // Punctuation-only Tier 1 zero-token prompt
  const qEn = handleTier1PreCheck('??', 'en');
  assert.equal(qEn.handled, true);
  assert.ok((qEn.reply || '').includes('DP Fashion'));

  const qBn = handleTier1PreCheck('?', 'bn');
  assert.equal(qBn.handled, true);
  assert.ok((qBn.reply || '').includes('DP Fashion'));

  // Top-6 compact catalog + pipe format
  const products = Array.from({ length: 10 }, (_, i) => ({
    id: `p-${i}`,
    titleEn: `Three Piece ${i}`,
    titleBn: `থ্রি পিস ${i}`,
    priceBDT: 3200 + i * 100,
    colors: ['Emerald', 'Gold'],
    variants: [{ stock: 4 }],
  }));
  const top6 = selectRelevantProductsForQuery(products, 'three piece', 6);
  assert.equal(top6.length, 6);
  const lines = formatCompactCatalogLines(top6).split('\n');
  assert.equal(lines.length, 6);
  assert.ok(lines[0].includes(' | ') && lines[0].includes('BDT'));

  // Leading-slash JSON key normalization & anti-JSON leak sanitization
  const leadingSlashOut = parseCustomerServiceAiOutput(
    '```json\n{"/reply":"Yes, Noor-e-Zar is in stock!","/recommendedProductIds":["p-1"],"/needsSupportTicket":false}\n```'
  );
  assert.equal(leadingSlashOut.reply, 'Yes, Noor-e-Zar is in stock!');
  assert.deepEqual(leadingSlashOut.recommendedProductIds, ['p-1']);
  assert.equal(leadingSlashOut.needsSupportTicket, false);

  assert.equal(
    sanitizeAssistantReply('```json\n{"reply":"Clean reply without braces"}\n```'),
    'Clean reply without braces'
  );
  assert.ok(!sanitizeAssistantReply('{"broken": "unclosed').includes('{"broken"'));

  // Reply cache URL varies across catalog revision
  assert.notEqual(
    buildAgentBReplyCacheUrl('en', 'emerald lawn', '1-10'),
    buildAgentBReplyCacheUrl('en', 'emerald lawn', '1-11')
  );
});

test('Phase 6 Item 5: Isolated 30/15-message memory per agent (DP Fashion keys + cross-agent filter before slicing)', () => {
  assert.equal(AGENT_A_MAX_MEMORY_MESSAGES, 30);
  assert.equal(AGENT_A_MAX_MEMORY_CHARS, 280);
  assert.equal(AGENT_B_MAX_MEMORY_MESSAGES, 15);
  assert.equal(AGENT_B_MAX_MEMORY_CHARS, 220);
  assert.equal(DEFAULT_CS_DAILY_CHAT_LIMIT, 500);

  const sectionSrc = fs.readFileSync(
    path.join(process.cwd(), 'src', 'components', 'admin', 'AdminAgentSection.tsx'),
    'utf8'
  );
  assert.ok(sectionSrc.includes('dpfashion_agent_a_memory_v2'));
  assert.ok(sectionSrc.includes('dpfashion_agent_b_memory_v1'));
  assert.ok(sectionSrc.includes('dpfashion_agent_a_active_draft_v1'));
  assert.equal(sectionSrc.includes('dpstudio_agent_'), false);
  assert.equal(sectionSrc.includes('foran_'), false);

  // Mix valid messages + poisoned cross-agent messages; filtering happens BEFORE slicing to 30
  const mixedForA = [
    ...Array.from({ length: 33 }, (_, i) => ({
      role: 'user' as const,
      content: `Manager Turn ${i + 1}`,
    })),
    { role: 'assistant' as const, content: 'Agent B customer concierge note dpfashion_agent_b_memory_v1' },
    { role: 'user' as const, content: 'Final Manager Turn 34' },
  ];
  const formattedA = formatAgentConversationMemory(mixedForA);
  assert.equal(formattedA.includes('dpfashion_agent_b_memory_v1'), false);
  assert.equal(formattedA.split('\n').length, 30);
  assert.ok(formattedA.includes('Final Manager Turn 34'));
  assert.equal(formattedA.includes('Manager Turn 1\n'), false);

  const mixedForB = [
    ...Array.from({ length: 17 }, (_, i) => ({
      role: 'user' as const,
      content: `Shopper Turn ${i + 1}`,
    })),
    { role: 'assistant' as const, content: 'Store Manager cms_command pending_action dpfashion_agent_a_memory_v2' },
    { role: 'user' as const, content: 'Latest Shopper Question' },
  ];
  const formattedB = formatAgentBConversationMemory(mixedForB);
  assert.equal(formattedB.includes('dpfashion_agent_a_memory_v2'), false);
  assert.equal(formattedB.split('\n').length, 15);
  assert.ok(formattedB.includes('Latest Shopper Question'));

  // Color placeholder filtering preserves valid colors/shades while stripping N/A/NA/NONE/প্রযোজ্য নয়
  const lines = formatCompactCatalogLines([
    { id: 'p-1', tEn: 'Zayra Lawn', tBn: 'জায়রা লন', p: 4200, c: ['Emerald', 'N/A', 'NA', 'NONE', 'প্রযোজ্য নয়', 'Ivory'], st: 12 },
    { id: 'p-2', tEn: 'No Color Set', tBn: 'সেট', p: 3000, c: ['N/A', 'প্রযোজ্য নয়'], st: 5 },
  ]);
  assert.ok(lines.includes('Colors: Emerald/Ivory'));
  assert.ok(lines.includes('Colors: Standard'));
  assert.equal(lines.includes('প্রযোজ্য'), false);

  // CS chat count deterministic fast path & inline fresh-bubble race guard
  assert.equal(resolveDeterministicStoreManagerPlan('আজকে কয়জন কাস্টমার চ্যাট করেছে?')?.commandType, 'store_analytics_summary');
  assert.equal(resolveDeterministicStoreManagerPlan('show customer service chat count')?.commandType, 'store_analytics_summary');
  const adminSrc = fs.readFileSync(path.join(process.cwd(), 'src', 'components', 'AdminPortal.tsx'), 'utf8');
  assert.ok(adminSrc.includes("data.commandType === 'prepare_product_draft'"));
  assert.ok(adminSrc.includes('handledInlineInStudio'));
});

test('Phase 6 Item 6: Always-open 8 permissions + strict server-side read_only and scope HTTP 403 enforcement', async () => {
  assert.equal(DEFAULT_AGENT_CONFIG.agentA.permissions.read_only, false);
  assert.equal(DEFAULT_AGENT_CONFIG.agentA.requireApprovalForHighRisk, true);

  const sectionSrc = fs.readFileSync(
    path.join(process.cwd(), 'src', 'components', 'admin', 'AdminAgentSection.tsx'),
    'utf8'
  );
  for (const key of [
    'read_only',
    'content_editing',
    'product_management',
    'product_image_management',
    'inventory_management',
    'order_management',
    'customer_support_tools',
    'cms_management',
  ]) {
    assert.ok(sectionSrc.includes(`key: '${key}'`), `Missing permission toggle: ${key}`);
  }

  // Unit denial resolver
  const readOnlyCheck = resolvePermissionDenial({
    action: 'cms_command',
    commandType: 'update_price',
    permissions: { read_only: true },
  });
  assert.equal(readOnlyCheck.denied, true);
  assert.ok(/read-only/i.test(readOnlyCheck.reason || ''));

  const orderPermCheck = resolvePermissionDenial({
    action: 'cms_command',
    commandType: 'update_order_status',
    permissions: { order_management: false },
  });
  assert.equal(orderPermCheck.denied, true);
  assert.ok(orderPermCheck.reason?.includes('Order Management'));

  assert.equal(
    resolvePermissionDenial({
      action: 'cms_command',
      commandType: 'store_analytics_summary',
      permissions: { read_only: true },
    }).denied,
    false
  );

  // Endpoint HTTP 403 on read_only across cms_command, generate_seo, and analyze_product_image
  const readOnlyPerms = { ...DEFAULT_AGENT_CONFIG.agentA.permissions, read_only: true };
  const adminEnv = {
    SUPABASE_URL: 'https://example.supabase.co',
    SUPABASE_SERVICE_ROLE_KEY: 'srv-key',
    GEMINI_API_KEY: 'AIzaTestKey123',
  };
  const origFetch = globalThis.fetch;
  resetAdminAuthCacheForTests();
  globalThis.fetch = createMockSupabaseFetch() as typeof fetch;
  try {
    for (const body of [
      { action: 'cms_command', instruction: 'Set Dhaka delivery fee to 80', permissions: readOnlyPerms },
      { action: 'generate_seo', topic: 'Emerald Three Piece', permissions: readOnlyPerms },
      {
        action: 'analyze_product_image',
        imageUrl: 'https://example.com/dress.jpg',
        saveDraft: true,
        permissions: readOnlyPerms,
      },
    ]) {
      const res = await handleAgentA(
        new Request('https://dpfashion.com/api/agent-a', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: 'Bearer tok' },
          body: JSON.stringify(body),
        }),
        adminEnv
      );
      assert.equal(res.status, 403, `Expected HTTP 403 for read_only on ${body.action}`);
      const json = (await res.json()) as { ok?: boolean; executed?: boolean };
      assert.equal(json.ok, false);
      assert.equal(json.executed, false);
    }
  } finally {
    globalThis.fetch = origFetch;
    resetAdminAuthCacheForTests();
  }
});

test('Phase 6 Item 7: All 10 STORE_MANAGER_APPROVAL_COMMANDS return executed=false, requiresApproval=true, pending_action; UI renders two buttons', async () => {
  assert.equal(STORE_MANAGER_APPROVAL_COMMANDS.size, 10);
  for (const cmd of [
    'create_product',
    'update_price',
    'update_stock',
    'toggle_featured',
    'update_seo',
    'delete_product',
    'create_category',
    'update_cms_delivery',
    'update_cms_announcement',
    'update_order_status',
  ]) {
    assert.ok(STORE_MANAGER_APPROVAL_COMMANDS.has(cmd), `Missing approval command: ${cmd}`);
  }

  // Deterministic mutation without confirmHighRisk -> executed: false, requiresApproval: true, pending_action populated
  const mockEnv = {
    SUPABASE_URL: 'https://example.supabase.co',
    SUPABASE_SERVICE_ROLE_KEY: 'srv-key',
    GEMINI_API_KEY: 'AIzaTestKey123',
  };
  const origFetch = globalThis.fetch;
  resetAdminAuthCacheForTests();
  globalThis.fetch = createMockSupabaseFetch() as typeof fetch;
  try {
    const res = await handleAgentA(
      new Request('https://dpfashion.com/api/agent-a', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer tok' },
        body: JSON.stringify({
          action: 'cms_command',
          instruction: 'set dhaka delivery fee to 85',
          permissions: { ...DEFAULT_AGENT_CONFIG.agentA.permissions, read_only: false, cms_management: true },
          requireApprovalForHighRisk: true,
        }),
      }),
      mockEnv
    );
    assert.equal(res.status, 200);
    const json = (await res.json()) as {
      executed?: boolean;
      requiresApproval?: boolean;
      pending_action?: { actionType?: string; targetEntity?: string; fields?: Record<string, unknown> };
    };
    assert.equal(json.executed, false);
    assert.equal(json.requiresApproval, true);
    assert.equal(json.pending_action?.actionType, 'update_cms_delivery');
    assert.equal(json.pending_action?.targetEntity, 'cms');
    assert.equal(json.pending_action?.fields?.dhakaDeliveryFee, 85);
  } finally {
    globalThis.fetch = origFetch;
    resetAdminAuthCacheForTests();
  }

  const sectionSrc = fs.readFileSync(
    path.join(process.cwd(), 'src', 'components', 'admin', 'AdminAgentSection.tsx'),
    'utf8'
  );
  assert.ok(sectionSrc.includes('Confirm &amp; Apply') || sectionSrc.includes('Confirm & Apply'));
  assert.ok(sectionSrc.includes('Not Confirmed / Edit'));
});

test('Phase 6 Item 8: 23505 duplicate-slug safety, clean 409 error, and orphan product rollback on stock insert failure', async () => {
  assert.equal(buildBaseSlug('Emerald Velvet! 3-Piece'), 'emerald-velvet-3-piece');
  assert.equal(isUniqueSlugViolation({ error: 'duplicate key value violates unique constraint (23505)' }), true);
  assert.ok(formatSlugConflictMessage('emerald-velvet', 'en').includes('emerald-velvet'));

  // 1) Pre-flight collision appends -2
  assert.equal(resolveUniqueProductSlug('emerald-velvet', ['emerald-velvet']), 'emerald-velvet-2');
  assert.equal(
    resolveUniqueProductSlug('emerald-velvet', ['emerald-velvet', 'emerald-velvet-2']),
    'emerald-velvet-3'
  );

  // 2) Concurrent 23505 race condition -> single retry succeeds
  const origFetch = globalThis.fetch;
  const mockEnv = { SUPABASE_URL: 'https://example.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'srv-key' };
  let sawRetrySlug = '';
  globalThis.fetch = createMockSupabaseFetch({
    onInsertProduct: (row, attempt) => {
      if (attempt === 1) {
        return new Response(
          JSON.stringify({ code: '23505', message: 'duplicate key value violates unique constraint "products_slug_key"' }),
          { status: 409 }
        );
      }
      sawRetrySlug = String(row.slug || '');
      return new Response(JSON.stringify([row]), { status: 201 });
    },
    onInsertStock: () => new Response(JSON.stringify([]), { status: 201 }),
  }) as typeof fetch;
  try {
    const res = await insertProductWithSlugSafety({
      baseSlugInput: 'Royal Silk',
      existingSlugs: [],
      buildRow: ({ id, slug }) => ({ id, slug, title_en: 'Royal Silk', title_bn: 'রয়্যাল সিল্ক' }),
      stockInit: async () => ({ ok: true }),
      env: mockEnv,
      lang: 'en',
    });
    assert.equal(res.ok, true);
    assert.ok(sawRetrySlug.startsWith('royal-silk-'));
  } finally {
    globalThis.fetch = origFetch;
  }

  // 3) Double 23505 -> clean HTTP 409 conflict
  globalThis.fetch = createMockSupabaseFetch({
    onInsertProduct: () =>
      new Response(JSON.stringify({ code: '23505', message: 'duplicate key value violates unique constraint' }), {
        status: 409,
      }),
  }) as typeof fetch;
  try {
    const res = await insertProductWithSlugSafety({
      baseSlugInput: 'Dupe Slug',
      existingSlugs: [],
      buildRow: ({ id, slug }) => ({ id, slug, title_en: 'Dupe', title_bn: 'ডুপ' }),
      env: mockEnv,
      lang: 'en',
    });
    assert.equal(res.ok, false);
    assert.equal(res.status, 409);
    assert.ok(res.error?.includes('already exists'));
  } finally {
    globalThis.fetch = origFetch;
  }

  // 4) Orphan product_stock & products cleanup if stock insert fails
  const deletedUrls: string[] = [];
  globalThis.fetch = createMockSupabaseFetch({
    onInsertProduct: (row) => new Response(JSON.stringify([row]), { status: 201 }),
    deletedUrls,
  }) as typeof fetch;
  try {
    const res = await insertProductWithSlugSafety({
      baseSlugInput: 'Orphan Set',
      existingSlugs: [],
      buildRow: ({ id, slug }) => ({ id, slug, title_en: 'Orphan', title_bn: 'অর্ফান' }),
      stockInit: async () => ({ ok: false, error: 'stock constraint failed' }),
      env: mockEnv,
      lang: 'en',
    });
    assert.equal(res.ok, false);
    assert.ok(deletedUrls.some((u) => u.includes('/product_stock?product_id=eq.prod-orphan-set')));
    assert.ok(deletedUrls.some((u) => u.includes('/products?id=eq.prod-orphan-set')));
  } finally {
    globalThis.fetch = origFetch;
  }

  // 5) Category 23505 single retry
  let catRetrySlug = '';
  globalThis.fetch = createMockSupabaseFetch({
    onInsertCategory: (row, attempt) => {
      if (attempt === 1) {
        return new Response(JSON.stringify({ code: '23505', message: 'duplicate key value' }), { status: 409 });
      }
      catRetrySlug = String(row.slug || '');
      return new Response(JSON.stringify([row]), { status: 201 });
    },
  }) as typeof fetch;
  try {
    const res = await insertCategoryWithSlugSafety({
      baseSlugInput: 'Festive Edit',
      existingSlugs: [],
      buildRow: ({ id, slug }) => ({ id, slug, name_en: 'Festive Edit', name_bn: 'ফেস্টিভ' }),
      env: mockEnv,
      lang: 'en',
    });
    assert.equal(res.ok, true);
    assert.ok(catRetrySlug.startsWith('festive-edit-'));
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('Phase 6 Item 9 & 10: Admin API key carry-over on slot reorder, clearApiKey sync, password-popup-free input, and inline test telemetry', async () => {
  const aiCardSrc = fs.readFileSync(
    path.join(process.cwd(), 'src', 'components', 'admin', 'AdminAiProviderCard.tsx'),
    'utf8'
  );
  assert.ok(aiCardSrc.includes('type="text"'));
  assert.equal(aiCardSrc.includes('type="password"'), false);
  assert.ok(aiCardSrc.includes('WebkitTextSecurity'));
  assert.ok(aiCardSrc.includes('carryOverFromSlot'));
  assert.ok(aiCardSrc.includes('aiTestFeedback'));
  assert.ok(aiCardSrc.includes('budgetLabel="22s budget"'));

  // Server-side carry-over & clearApiKey test via /api/admin/ai-config
  let persistedBody: Record<string, unknown> | null = null;
  const origFetch = globalThis.fetch;
  resetAdminAuthCacheForTests();
  globalThis.fetch = createMockSupabaseFetch({
    adminIntegrationsValue: {
      aiConfigCustomerService: {
        provider: 'workers_ai',
        model: DEFAULT_WORKERS_AI_8B_MODEL,
        baseUrl: '',
        authHeaderMode: 'bearer',
        customHeaderName: 'X-API-Key',
        apiKey: '',
        failovers: [
          {
            enabled: true,
            provider: 'gemini',
            model: 'gemini-helium',
            baseUrl: '',
            authHeaderMode: 'bearer',
            customHeaderName: 'X-API-Key',
            apiKey: 'AIzaSavedSlot1Secret999',
          },
          {
            enabled: false,
            provider: 'openai_compatible',
            model: 'gpt-4o-mini',
            baseUrl: 'https://api.openai.com/v1/chat/completions',
            authHeaderMode: 'bearer',
            customHeaderName: 'X-API-Key',
            apiKey: '',
          },
        ],
      },
    },
    onPersistSiteSettings: (body) => {
      persistedBody = body;
    },
  }) as typeof fetch;

  try {
    invalidateAiConfigCache();
    // Move Gemini from Slot 1 to Slot 2 without retyping API key
    const resCarry = await handleAdminMutationOrQuery(
      new Request('https://dpfashion.com/api/admin/ai-config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer tok' },
        body: JSON.stringify({
          target: 'customer_service',
          action: 'save_slot',
          slotIndex: 2,
          enabled: true,
          provider: 'gemini',
          model: 'gemini-helium',
          carryOverFromSlot: 1,
        }),
      }),
      { SUPABASE_URL: 'https://example.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'srv-key' }
    );
    assert.ok(resCarry);
    assert.equal(resCarry.status, 200);
    const savedConfig = (
      (persistedBody as { value?: { aiConfigCustomerService?: { failovers?: Array<{ apiKey?: string }> } } } | null)
        ?.value
    )?.aiConfigCustomerService;
    assert.equal(savedConfig?.failovers?.[1]?.apiKey, 'AIzaSavedSlot1Secret999');

    // clearApiKey explicitly clears DB key even when no new input is provided
    const carryJson = (await resCarry.json()) as {
      customerService?: { slots?: Array<{ hasDbKey?: boolean }> };
    };
    assert.equal(carryJson.customerService?.slots?.[2]?.hasDbKey, true);

    invalidateAiConfigCache();
    const resClear = await handleAdminMutationOrQuery(
      new Request('https://dpfashion.com/api/admin/ai-config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer tok' },
        body: JSON.stringify({
          target: 'customer_service',
          action: 'save_slot',
          slotIndex: 1,
          enabled: true,
          provider: 'gemini',
          model: 'gemini-helium',
          clearApiKey: true,
          apiKey: '',
        }),
      }),
      { SUPABASE_URL: 'https://example.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'srv-key' }
    );
    assert.ok(resClear);
    assert.equal(resClear.status, 200);
    const clearJson = (await resClear.json()) as {
      customerService?: { slots?: Array<{ hasDbKey?: boolean }> };
    };
    assert.equal(clearJson.customerService?.slots?.[1]?.hasDbKey, false);
  } finally {
    globalThis.fetch = origFetch;
    resetAdminAuthCacheForTests();
  }
});

test('Phase 6 Regression: Confirm & Apply replays pending_action with 0 duplicate LLM calls, truncated primitive JSON repairs safely, and preview /api/admin/ai-config works in dev without 503', async () => {
  // 1) repairTruncatedJson repairs incomplete trailing boolean/null/number tokens without breaking complete tokens
  const truncBool = parseAgentJsonPayload('{"commandType":"toggle_featured","featured": tru');
  assert.ok(truncBool);
  assert.equal(truncBool.commandType, 'toggle_featured');

  const truncNull = parseAgentJsonPayload('{"tags":["festive", nul');
  assert.ok(truncNull);
  assert.deepEqual(truncNull.tags, ['festive']);

  const truncDecimal = parseAgentJsonPayload('{"commandType":"update_price","priceBDT": 4750.');
  assert.ok(truncDecimal);
  assert.equal(truncDecimal.priceBDT, 4750);

  const validBool = parseAgentJsonPayload('{"commandType":"toggle_featured","featured":true}');
  assert.equal(validBool?.featured, true);

  // 2) Confirm & Apply replays pending_action with zero duplicate Gemini calls (total Gemini calls === 1 across Gate + Confirm)
  const origFetch = globalThis.fetch;
  let geminiCalls = 0;
  let supaUpdateCount = 0;
  resetAdminAuthCacheForTests();
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const rawUrl = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    if (rawUrl.includes('generativelanguage.googleapis.com')) {
      geminiCalls += 1;
      return new Response(
        JSON.stringify({
          candidates: [
            {
              finishReason: 'STOP',
              content: {
                parts: [
                  {
                    text: JSON.stringify({
                      commandType: 'update_price',
                      targetProductId: 'prod-1',
                      priceBDT: 4750,
                      message: 'Update price of Noor-e-Zar Royal Silk Three-Piece to BDT 4750.',
                    }),
                  },
                ],
              },
            },
          ],
        }),
        { status: 200 }
      );
    }
    if (rawUrl.includes('/auth/v1/user')) {
      return Response.json({ id: '00000000-0000-4000-8000-000000000001', email: 'owner@dpfashion.com', email_confirmed_at: '2026-01-01T00:00:00Z' });
    }
    if (rawUrl.includes('/rest/v1/admins')) {
      return Response.json([{ uid: '00000000-0000-4000-8000-000000000001', email: 'owner@dpfashion.com', role: 'super_admin' }]);
    }
    if (rawUrl.includes('/rest/v1/products')) {
      if ((init?.method || 'GET').toUpperCase() === 'PATCH') {
        supaUpdateCount += 1;
        return Response.json([{ id: 'prod-1', price_bdt: 4750 }]);
      }
      return Response.json([
        { id: 'prod-1', slug: 'noor-e-zar', title_en: 'Noor-e-Zar Royal Silk Three-Piece', title_bn: 'নূর-ই-জার', price_bdt: 4250, variants: [] },
      ]);
    }
    if (rawUrl.includes('/rest/v1/categories')) {
      return Response.json([{ id: 'cat-georgette', slug: 'georgette', name_en: 'Georgette', name_bn: 'জর্জেট' }]);
    }
    return Response.json([]);
  }) as typeof fetch;

  const liveEnv = {
    SUPABASE_URL: 'https://example.supabase.co',
    SUPABASE_SERVICE_ROLE_KEY: 'srv-key',
    GEMINI_API_KEY: 'AIzaTestKey123',
  };

  try {
    const gateRes = await handleAgentA(
      new Request('https://dpfashion.com/api/agent-a', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer tok' },
        body: JSON.stringify({
          action: 'cms_command',
          instruction: 'Update price of Noor-e-Zar to 4750',
          permissions: { ...DEFAULT_AGENT_CONFIG.agentA.permissions, read_only: false, product_management: true },
          requireApprovalForHighRisk: true,
        }),
      }),
      liveEnv
    );
    assert.equal(gateRes.status, 200);
    const gateJson = (await gateRes.json()) as {
      requiresApproval?: boolean;
      executed?: boolean;
      pending_action?: Record<string, unknown>;
    };
    assert.equal(gateJson.requiresApproval, true);
    assert.equal(gateJson.executed, false);
    assert.equal(geminiCalls, 1);

    const confirmRes = await handleAgentA(
      new Request('https://dpfashion.com/api/agent-a', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer tok' },
        body: JSON.stringify({
          action: 'cms_command',
          instruction: 'Update price of Noor-e-Zar to 4750',
          confirmHighRisk: true,
          pendingAction: gateJson.pending_action,
          permissions: { ...DEFAULT_AGENT_CONFIG.agentA.permissions, read_only: false, product_management: true },
          requireApprovalForHighRisk: true,
        }),
      }),
      liveEnv
    );
    assert.equal(confirmRes.status, 200);
    const confirmJson = (await confirmRes.json()) as { executed?: boolean; fastPath?: boolean; model?: string };
    assert.equal(confirmJson.executed, true);
    assert.equal(confirmJson.fastPath, true);
    assert.equal(confirmJson.model, 'confirmed-pending-action');
    assert.equal(geminiCalls, 1, 'Confirm & Apply must NOT re-invoke the LLM');
    assert.equal(supaUpdateCount, 1);

    // 3) Dev/preview /api/admin/ai-config without SUPABASE_SERVICE_ROLE_KEY returns 200 on localhost (never 503), while prod host returns 401
    resetMockPreviewDualAiConfigs();
    resetAdminAuthCacheForTests();
    const devNoDbEnv = { ENVIRONMENT: 'development', ENABLE_MOCK_FALLBACK: 'true', GEMINI_API_KEY: 'AIzaTestKey123' };
    const devGet = await handleAdminMutationOrQuery(
      new Request('http://localhost:3000/api/admin/ai-config', {
        method: 'GET',
        headers: { Authorization: 'Bearer mock-admin-token' },
      }),
      devNoDbEnv
    );
    assert.ok(devGet);
    assert.equal(devGet.status, 200);

    const devSave = await handleAdminMutationOrQuery(
      new Request('http://localhost:3000/api/admin/ai-config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer mock-admin-token' },
        body: JSON.stringify({
          target: 'store_manager',
          action: 'save_slot',
          slotIndex: 0,
          provider: 'gemini',
          model: 'gemini-helium',
        }),
      }),
      devNoDbEnv
    );
    assert.ok(devSave);
    assert.equal(devSave.status, 200);

    // Production host rejects mock-admin-token with 401 even without DB key
    const prodBlocked = await handleAdminMutationOrQuery(
      new Request('https://dpfashion.com/api/admin/ai-config', {
        method: 'GET',
        headers: { Authorization: 'Bearer mock-admin-token' },
      }),
      { ENVIRONMENT: 'production', ENABLE_MOCK_FALLBACK: 'false' }
    );
    assert.ok(prodBlocked);
    assert.equal(prodBlocked.status, 401);

    // 4) Upstream AI failure skips duplicate compact-JSON retry, returns 502 in production, and falls back cleanly in dev/preview without DB
    let upstreamFailCalls = 0;
    globalThis.fetch = (async (input: string | URL | Request) => {
      const rawUrl = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (rawUrl.includes('generativelanguage.googleapis.com')) {
        upstreamFailCalls += 1;
        return new Response(JSON.stringify({ error: { message: 'Gateway timeout' } }), { status: 504 });
      }
      if (rawUrl.includes('/auth/v1/user')) {
        return Response.json({ id: '00000000-0000-4000-8000-000000000001', email: 'owner@dpfashion.com', email_confirmed_at: '2026-01-01T00:00:00Z' });
      }
      if (rawUrl.includes('/rest/v1/admins')) {
        return Response.json([{ uid: '00000000-0000-4000-8000-000000000001', email: 'owner@dpfashion.com', role: 'super_admin' }]);
      }
      return Response.json([]);
    }) as typeof fetch;

    resetAdminAuthCacheForTests();
    const prodFailRes = await handleAgentA(
      new Request('https://dpfashion.com/api/agent-a', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer tok' },
        body: JSON.stringify({
          action: 'generate_seo',
          topic: 'Royal Silk',
          permissions: { ...DEFAULT_AGENT_CONFIG.agentA.permissions, read_only: false, content_editing: true },
        }),
      }),
      liveEnv
    );
    assert.equal(prodFailRes.status, 502);
    // 2 Gemini cascade models on firstRes, 0 redundant second-pass compact retries (would be 4 if retried)
    assert.equal(upstreamFailCalls, 2);

    resetAdminAuthCacheForTests();
    const devFallbackRes = await handleAgentA(
      new Request('http://localhost:3000/api/agent-a', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer mock-admin-token' },
        body: JSON.stringify({
          action: 'cms_command',
          instruction: 'Update price of Noor-e-Zar to 4750',
          permissions: { ...DEFAULT_AGENT_CONFIG.agentA.permissions, read_only: false, product_management: true },
          requireApprovalForHighRisk: true,
        }),
      }),
      devNoDbEnv
    );
    assert.equal(devFallbackRes.status, 200);
    const devFallbackJson = (await devFallbackRes.json()) as {
      ok?: boolean;
      mock?: boolean;
      requiresApproval?: boolean;
      pending_action?: { actionType?: string; targetId?: string };
    };
    assert.equal(devFallbackJson.ok, true);
    assert.equal(devFallbackJson.mock, true);
    assert.equal(devFallbackJson.requiresApproval, true);
    assert.equal(devFallbackJson.pending_action?.actionType, 'update_price');
    assert.equal(devFallbackJson.pending_action?.targetId, 'prod-1');
  } finally {
    globalThis.fetch = origFetch;
    resetMockPreviewDualAiConfigs();
    resetAdminAuthCacheForTests();
  }
});
