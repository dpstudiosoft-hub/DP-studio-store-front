import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';

const ROOT = process.cwd();
const OUTPUT_DIR = path.join(ROOT, 'public', 'docs');
const OUTPUT_PDF = path.join(OUTPUT_DIR, 'DP_Fashion_System_Manual.pdf');

function detectChromiumExecutable() {
  const candidates = [
    '/ms-playwright/chromium_headless_shell-1247/chrome-headless-shell-linux64/chrome-headless-shell',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/usr/bin/google-chrome',
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  const msRoot = '/ms-playwright';
  if (fs.existsSync(msRoot)) {
    for (const entry of fs.readdirSync(msRoot)) {
      const shell = path.join(msRoot, entry, 'chrome-headless-shell-linux64', 'chrome-headless-shell');
      if (fs.existsSync(shell)) return shell;
      const chrome = path.join(msRoot, entry, 'chrome-linux', 'chrome');
      if (fs.existsSync(chrome)) return chrome;
    }
  }
  return undefined;
}

function collectLiveStats() {
  const migDir = path.join(ROOT, 'supabase', 'migrations');
  const migrations = fs.existsSync(migDir)
    ? fs.readdirSync(migDir).filter((f) => f.endsWith('.sql')).sort()
    : [];

  const tableSet = new Set();
  for (const file of migrations) {
    const sql = fs.readFileSync(path.join(migDir, file), 'utf8');
    const matches = sql.matchAll(/create table if not exists public\.([a-z_]+)/gi);
    for (const m of matches) tableSet.add(m[1].toLowerCase());
  }

  let testCount = 0;
  for (const dir of ['src/lib', 'workers']) {
    const full = path.join(ROOT, dir);
    if (!fs.existsSync(full)) continue;
    for (const file of fs.readdirSync(full)) {
      if (!file.endsWith('.test.ts')) continue;
      const src = fs.readFileSync(path.join(full, file), 'utf8');
      const matches = src.match(/^\s*test\s*\(/gm);
      testCount += matches ? matches.length : 0;
    }
  }

  const adminPortalPath = path.join(ROOT, 'src', 'components', 'AdminPortal.tsx');
  let cmsTabsCount = 12;
  if (fs.existsSync(adminPortalPath)) {
    const src = fs.readFileSync(adminPortalPath, 'utf8');
    const block = /type AdminTab =([\s\S]*?);/.exec(src);
    if (block) {
      const items = block[1].match(/'[a-z]+'/g);
      if (items && items.length > 0) cmsTabsCount = items.length;
    }
  }

  return {
    migrations,
    migrationCount: migrations.length,
    tables: Array.from(tableSet).sort(),
    tableCount: tableSet.size,
    cmsTabsCount,
    testCount,
  };
}

function buildHtml(stats) {
  const generatedDate = new Date().toISOString().slice(0, 10);

  const fig1ArchitectureSvg = `
  <svg viewBox="0 0 820 295" width="100%" xmlns="http://www.w3.org/2000/svg" font-family="Inter, Arial, sans-serif">
    <defs>
      <marker id="arrTeal" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto">
        <path d="M0,1 L7,4 L0,7 Z" fill="#0B4A4F"/>
      </marker>
      <marker id="arrGold" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto">
        <path d="M0,1 L7,4 L0,7 Z" fill="#A87E38"/>
      </marker>
    </defs>
    <rect x="0" y="0" width="820" height="295" rx="10" fill="#FAF8F3" stroke="#E2DAC8" stroke-width="1"/>

    <!-- Layer 1: Client -->
    <rect x="20" y="34" width="170" height="225" rx="8" fill="#FFFFFF" stroke="#0B4A4F" stroke-width="1.5"/>
    <rect x="20" y="34" width="170" height="28" rx="8" fill="#0B2A2E"/>
    <rect x="20" y="50" width="170" height="12" fill="#0B2A2E"/>
    <text x="105" y="53" text-anchor="middle" fill="#F6E5C1" font-size="10.5" font-weight="700">1. CLIENT LAYER</text>
    <rect x="34" y="76" width="142" height="44" rx="5" fill="#F2F6F5" stroke="#BFD1CF"/>
    <text x="105" y="95" text-anchor="middle" fill="#0B2A2E" font-size="10" font-weight="700">React 19 + Vite SPA</text>
    <text x="105" y="110" text-anchor="middle" fill="#4A5E60" font-size="8.5">Storefront &amp; 12-Tab CMS</text>
    <rect x="34" y="132" width="142" height="40" rx="5" fill="#FBF6EA" stroke="#E3CFA4"/>
    <text x="105" y="149" text-anchor="middle" fill="#6F511A" font-size="9.5" font-weight="700">BD Phone Normalizer</text>
    <text x="105" y="163" text-anchor="middle" fill="#6F511A" font-size="8">01 / 8801 / +8801 / ০-৯</text>
    <rect x="34" y="184" width="142" height="40" rx="5" fill="#F2F6F5" stroke="#BFD1CF"/>
    <text x="105" y="201" text-anchor="middle" fill="#0B2A2E" font-size="9.5" font-weight="700">Cloudflare Turnstile</text>
    <text x="105" y="215" text-anchor="middle" fill="#4A5E60" font-size="8">Bot Protection Widget</text>
    <text x="105" y="246" text-anchor="middle" fill="#6F7D7E" font-size="8">HTTPS · Bearer JWT</text>

    <!-- Layer 2: Edge Worker -->
    <rect x="235" y="34" width="215" height="225" rx="8" fill="#FFFFFF" stroke="#A87E38" stroke-width="1.5"/>
    <rect x="235" y="34" width="215" height="28" rx="8" fill="#A87E38"/>
    <rect x="235" y="50" width="215" height="12" fill="#A87E38"/>
    <text x="342" y="53" text-anchor="middle" fill="#FFFFFF" font-size="10.5" font-weight="700">2. CLOUDFLARE EDGE WORKER</text>
    <rect x="250" y="76" width="185" height="36" rx="5" fill="#FBF6EA" stroke="#E3CFA4"/>
    <text x="342" y="92" text-anchor="middle" fill="#5A4014" font-size="9.5" font-weight="700">API Router (workers/index.ts)</text>
    <text x="342" y="105" text-anchor="middle" fill="#7A5A22" font-size="8">Orders · Admin · SEO · Rate Limit</text>
    <rect x="250" y="121" width="185" height="36" rx="5" fill="#F2F6F5" stroke="#BFD1CF"/>
    <text x="342" y="137" text-anchor="middle" fill="#0B2A2E" font-size="9.5" font-weight="700">RBAC Guard (requireAdmin)</text>
    <text x="342" y="150" text-anchor="middle" fill="#4A5E60" font-size="8">JWT Verify + admins table check</text>
    <rect x="250" y="166" width="185" height="36" rx="5" fill="#F2F6F5" stroke="#BFD1CF"/>
    <text x="342" y="182" text-anchor="middle" fill="#0B2A2E" font-size="9.5" font-weight="700">Clients History &amp; System Logs</text>
    <text x="342" y="195" text-anchor="middle" fill="#4A5E60" font-size="8">Merged Profiles · Super Admin Feed</text>
    <rect x="250" y="211" width="185" height="36" rx="5" fill="#F8F4EB" stroke="#DFD5BF"/>
    <text x="342" y="227" text-anchor="middle" fill="#0B2A2E" font-size="9.5" font-weight="700">AI Agent A/B &amp; PDF Engine</text>
    <text x="342" y="240" text-anchor="middle" fill="#4A5E60" font-size="8">Dynamic SSR · Invoice PDF Bytes</text>

    <!-- Layer 3: Supabase -->
    <rect x="495" y="34" width="155" height="225" rx="8" fill="#FFFFFF" stroke="#0B4A4F" stroke-width="1.5"/>
    <rect x="495" y="34" width="155" height="28" rx="8" fill="#0B2A2E"/>
    <rect x="495" y="50" width="155" height="12" fill="#0B2A2E"/>
    <text x="572" y="53" text-anchor="middle" fill="#F6E5C1" font-size="10.5" font-weight="700">3. SUPABASE</text>
    <rect x="508" y="76" width="129" height="44" rx="5" fill="#F2F6F5" stroke="#BFD1CF"/>
    <text x="572" y="95" text-anchor="middle" fill="#0B2A2E" font-size="9.5" font-weight="700">PostgreSQL (${stats.tableCount})</text>
    <text x="572" y="109" text-anchor="middle" fill="#4A5E60" font-size="8">Strict RLS + Atomic RPCs</text>
    <rect x="508" y="131" width="129" height="40" rx="5" fill="#F2F6F5" stroke="#BFD1CF"/>
    <text x="572" y="148" text-anchor="middle" fill="#0B2A2E" font-size="9.5" font-weight="700">Supabase Auth</text>
    <text x="572" y="162" text-anchor="middle" fill="#4A5E60" font-size="8">Email &amp; Google OAuth</text>
    <rect x="508" y="182" width="129" height="40" rx="5" fill="#FBF6EA" stroke="#E3CFA4"/>
    <text x="572" y="199" text-anchor="middle" fill="#6F511A" font-size="9.5" font-weight="700">Private Storage</text>
    <text x="572" y="213" text-anchor="middle" fill="#6F511A" font-size="8">MFS Proof &amp; Media Assets</text>
    <text x="572" y="246" text-anchor="middle" fill="#6F7D7E" font-size="8">service_role (Worker only)</text>

    <!-- Layer 4: External -->
    <rect x="682" y="34" width="118" height="225" rx="8" fill="#FFFFFF" stroke="#6E7C7E" stroke-width="1.2"/>
    <rect x="682" y="34" width="118" height="28" rx="8" fill="#324B4F"/>
    <rect x="682" y="50" width="118" height="12" fill="#324B4F"/>
    <text x="741" y="53" text-anchor="middle" fill="#FFFFFF" font-size="10" font-weight="700">4. INTEGRATIONS</text>
    <rect x="693" y="76" width="96" height="36" rx="4" fill="#F7F9F9" stroke="#CFD8D9"/>
    <text x="741" y="92" text-anchor="middle" fill="#1F3437" font-size="9" font-weight="700">SSLCommerz</text>
    <text x="741" y="104" text-anchor="middle" fill="#5D6F72" font-size="7.5">Cards / MFS Callback</text>
    <rect x="693" y="121" width="96" height="36" rx="4" fill="#F7F9F9" stroke="#CFD8D9"/>
    <text x="741" y="137" text-anchor="middle" fill="#1F3437" font-size="9" font-weight="700">Resend Email</text>
    <text x="741" y="149" text-anchor="middle" fill="#5D6F72" font-size="7.5">Order Receipts</text>
    <rect x="693" y="166" width="96" height="36" rx="4" fill="#F7F9F9" stroke="#CFD8D9"/>
    <text x="741" y="182" text-anchor="middle" fill="#1F3437" font-size="9" font-weight="700">Gemini AI API</text>
    <text x="741" y="194" text-anchor="middle" fill="#5D6F72" font-size="7.5">Agent A &amp; Agent B</text>
    <rect x="693" y="211" width="96" height="36" rx="4" fill="#F7F9F9" stroke="#CFD8D9"/>
    <text x="741" y="227" text-anchor="middle" fill="#1F3437" font-size="9" font-weight="700">Meta CAPI</text>
    <text x="741" y="239" text-anchor="middle" fill="#5D6F72" font-size="7.5">Server Conversion API</text>

    <!-- Arrows -->
    <line x1="190" y1="120" x2="233" y2="120" stroke="#0B4A4F" stroke-width="1.8" marker-end="url(#arrTeal)"/>
    <text x="211" y="113" text-anchor="middle" fill="#0B4A4F" font-size="7.5" font-weight="600">/api/*</text>
    <line x1="190" y1="195" x2="233" y2="195" stroke="#A87E38" stroke-width="1.5" marker-end="url(#arrGold)"/>
    <text x="211" y="188" text-anchor="middle" fill="#8D6826" font-size="7.5">Token</text>

    <line x1="450" y1="125" x2="493" y2="125" stroke="#0B4A4F" stroke-width="1.8" marker-end="url(#arrTeal)"/>
    <text x="471" y="118" text-anchor="middle" fill="#0B4A4F" font-size="7.5" font-weight="600">REST/RPC</text>
    <line x1="450" y1="205" x2="493" y2="205" stroke="#A87E38" stroke-width="1.5" marker-end="url(#arrGold)"/>
    <text x="471" y="198" text-anchor="middle" fill="#8D6826" font-size="7.5">Proof</text>

    <line x1="650" y1="145" x2="680" y2="145" stroke="#0B4A4F" stroke-width="1.6" stroke-dasharray="3,2" marker-end="url(#arrTeal)"/>
    <path d="M 450 245 Q 560 282 680 232" fill="none" stroke="#A87E38" stroke-width="1.4" marker-end="url(#arrGold)"/>
    <text x="565" y="276" text-anchor="middle" fill="#8D6826" font-size="7.5">Worker Secrets Only (No Browser Keys)</text>
  </svg>`;

  const fig2ErSvg = `
  <svg viewBox="0 0 820 315" width="100%" xmlns="http://www.w3.org/2000/svg" font-family="Inter, Arial, sans-serif">
    <rect x="0" y="0" width="820" height="315" rx="10" fill="#FAF8F3" stroke="#E2DAC8" stroke-width="1"/>

    <!-- Row 1: Catalog -->
    <g transform="translate(22,22)">
      <rect width="145" height="68" rx="6" fill="#FFFFFF" stroke="#0B4A4F" stroke-width="1.3"/>
      <rect width="145" height="20" rx="6" fill="#0B2A2E"/><rect y="12" width="145" height="8" fill="#0B2A2E"/>
      <text x="72" y="14" text-anchor="middle" fill="#F6E5C1" font-size="9.5" font-weight="700">categories</text>
      <text x="8" y="36" fill="#233739" font-size="8">PK id · parent_id (FK)</text>
      <text x="8" y="49" fill="#5A6C6E" font-size="8">slug · name_en · name_bn</text>
      <text x="8" y="61" fill="#5A6C6E" font-size="8">sort_order · is_active</text>
    </g>

    <g transform="translate(205,22)">
      <rect width="155" height="68" rx="6" fill="#FFFFFF" stroke="#0B4A4F" stroke-width="1.3"/>
      <rect width="155" height="20" rx="6" fill="#0B2A2E"/><rect y="12" width="155" height="8" fill="#0B2A2E"/>
      <text x="77" y="14" text-anchor="middle" fill="#F6E5C1" font-size="9.5" font-weight="700">products</text>
      <text x="8" y="36" fill="#233739" font-size="8">PK id · FK category_id</text>
      <text x="8" y="49" fill="#5A6C6E" font-size="8">slug · price_bdt · variants[]</text>
      <text x="8" y="61" fill="#5A6C6E" font-size="8">colors[] · is_active · seo</text>
    </g>

    <g transform="translate(398,22)">
      <rect width="145" height="68" rx="6" fill="#FFFFFF" stroke="#0B4A4F" stroke-width="1.3"/>
      <rect width="145" height="20" rx="6" fill="#0B2A2E"/><rect y="12" width="145" height="8" fill="#0B2A2E"/>
      <text x="72" y="14" text-anchor="middle" fill="#F6E5C1" font-size="9.5" font-weight="700">product_stock</text>
      <text x="8" y="36" fill="#233739" font-size="8">PK (product_id, variant_id)</text>
      <text x="8" y="49" fill="#5A6C6E" font-size="8">FK product_id → products</text>
      <text x="8" y="61" fill="#5A6C6E" font-size="8">stock &gt;= 0 · atomic lock</text>
    </g>

    <g transform="translate(580,22)">
      <rect width="110" height="68" rx="6" fill="#FFFFFF" stroke="#A87E38" stroke-width="1.2"/>
      <rect width="110" height="20" rx="6" fill="#A87E38"/><rect y="12" width="110" height="8" fill="#A87E38"/>
      <text x="55" y="14" text-anchor="middle" fill="#FFFFFF" font-size="9" font-weight="700">promo_codes</text>
      <text x="8" y="36" fill="#5A4014" font-size="8">PK code</text>
      <text x="8" y="49" fill="#7A5A22" font-size="8">discount_type/value</text>
      <text x="8" y="61" fill="#7A5A22" font-size="8">usage_limit · active</text>
    </g>

    <g transform="translate(702,22)">
      <rect width="98" height="68" rx="6" fill="#FFFFFF" stroke="#A87E38" stroke-width="1.2"/>
      <rect width="98" height="20" rx="6" fill="#A87E38"/><rect y="12" width="98" height="8" fill="#A87E38"/>
      <text x="49" y="14" text-anchor="middle" fill="#FFFFFF" font-size="9" font-weight="700">promo_pages</text>
      <text x="8" y="36" fill="#5A4014" font-size="8">PK id · slug</text>
      <text x="8" y="49" fill="#7A5A22" font-size="8">product_ids[]</text>
      <text x="8" y="61" fill="#7A5A22" font-size="8">is_published</text>
    </g>

    <!-- Row 2: Customers & Orders -->
    <g transform="translate(22,124)">
      <rect width="150" height="72" rx="6" fill="#FFFFFF" stroke="#0B4A4F" stroke-width="1.3"/>
      <rect width="150" height="20" rx="6" fill="#0B2A2E"/><rect y="12" width="150" height="8" fill="#0B2A2E"/>
      <text x="75" y="14" text-anchor="middle" fill="#F6E5C1" font-size="9.5" font-weight="700">customers</text>
      <text x="8" y="36" fill="#233739" font-size="8">PK id · UQ uid (Auth)</text>
      <text x="8" y="49" fill="#5A6C6E" font-size="8">name · email · phone</text>
      <text x="8" y="62" fill="#5A6C6E" font-size="8">default_city · address</text>
    </g>

    <g transform="translate(205,118)">
      <rect width="175" height="84" rx="6" fill="#FFFFFF" stroke="#A87E38" stroke-width="1.8"/>
      <rect width="175" height="21" rx="6" fill="#0B2A2E"/><rect y="13" width="175" height="8" fill="#0B2A2E"/>
      <text x="87" y="15" text-anchor="middle" fill="#F6E5C1" font-size="10" font-weight="700">orders (CORE)</text>
      <text x="8" y="37" fill="#233739" font-size="8">PK id · UQ order_number</text>
      <text x="8" y="50" fill="#5A6C6E" font-size="8">customer_uid (nullable) · phone</text>
      <text x="8" y="63" fill="#5A6C6E" font-size="8">items jsonb · totals · status</text>
      <text x="8" y="76" fill="#7A5A22" font-size="8">payment_method · proof_path</text>
    </g>

    <g transform="translate(415,124)">
      <rect width="155" height="72" rx="6" fill="#FFFFFF" stroke="#0B4A4F" stroke-width="1.3"/>
      <rect width="155" height="20" rx="6" fill="#324B4F"/><rect y="12" width="155" height="8" fill="#324B4F"/>
      <text x="77" y="14" text-anchor="middle" fill="#FFFFFF" font-size="9" font-weight="700">payment_transactions</text>
      <text x="8" y="36" fill="#233739" font-size="8">PK id · FK order_number</text>
      <text x="8" y="49" fill="#5A6C6E" font-size="8">gateway · tran_id · status</text>
      <text x="8" y="62" fill="#5A6C6E" font-size="8">amount_bdt · raw payload</text>
    </g>

    <g transform="translate(600,124)">
      <rect width="200" height="72" rx="6" fill="#FFFFFF" stroke="#0B4A4F" stroke-width="1.3"/>
      <rect width="200" height="20" rx="6" fill="#324B4F"/><rect y="12" width="200" height="8" fill="#324B4F"/>
      <text x="100" y="14" text-anchor="middle" fill="#FFFFFF" font-size="9" font-weight="700">order_tracking &amp; wishlists</text>
      <text x="8" y="36" fill="#233739" font-size="8">order_tracking: synced via trigger</text>
      <text x="8" y="49" fill="#5A6C6E" font-size="8">wishlists: customer_uid + product_id</text>
      <text x="8" y="62" fill="#5A6C6E" font-size="8">support_tickets: contact &amp; Agent B</text>
    </g>

    <!-- Row 3: Governance, Comms, Observability -->
    <g transform="translate(22,228)">
      <rect width="150" height="68" rx="6" fill="#FFFFFF" stroke="#7A2E2E" stroke-width="1.4"/>
      <rect width="150" height="20" rx="6" fill="#7A2E2E"/><rect y="12" width="150" height="8" fill="#7A2E2E"/>
      <text x="75" y="14" text-anchor="middle" fill="#FFFFFF" font-size="9.5" font-weight="700">admins (RBAC)</text>
      <text x="8" y="36" fill="#4D1F1F" font-size="8">PK uid · UQ email</text>
      <text x="8" y="49" fill="#6B3232" font-size="8">role: admin | super_admin</text>
      <text x="8" y="61" fill="#6B3232" font-size="8">is_dp_admin() / super_admin()</text>
    </g>

    <g transform="translate(205,228)">
      <rect width="190" height="68" rx="6" fill="#FBF6EA" stroke="#A87E38" stroke-width="1.7"/>
      <rect width="190" height="20" rx="6" fill="#A87E38"/><rect y="12" width="190" height="8" fill="#A87E38"/>
      <text x="95" y="14" text-anchor="middle" fill="#FFFFFF" font-size="9.5" font-weight="700">system_logs (NEW · SUPER ONLY)</text>
      <text x="8" y="36" fill="#5A4014" font-size="8">PK id · category · level · direction</text>
      <text x="8" y="49" fill="#7A5A22" font-size="8">event · method · path · status_code</text>
      <text x="8" y="61" fill="#7A5A22" font-size="8">RLS: SELECT → is_dp_super_admin()</text>
    </g>

    <g transform="translate(422,228)">
      <rect width="180" height="68" rx="6" fill="#FFFFFF" stroke="#0B4A4F" stroke-width="1.3"/>
      <rect width="180" height="20" rx="6" fill="#324B4F"/><rect y="12" width="180" height="8" fill="#324B4F"/>
      <text x="90" y="14" text-anchor="middle" fill="#FFFFFF" font-size="9" font-weight="700">email_logs &amp; analytics_events</text>
      <text x="8" y="36" fill="#233739" font-size="8">email_logs: Resend audit trail</text>
      <text x="8" y="49" fill="#5A6C6E" font-size="8">site_analytics_events: 1st-party</text>
      <text x="8" y="61" fill="#5A6C6E" font-size="8">Indexed by created_at DESC</text>
    </g>

    <g transform="translate(625,228)">
      <rect width="175" height="68" rx="6" fill="#FFFFFF" stroke="#0B4A4F" stroke-width="1.3"/>
      <rect width="175" height="20" rx="6" fill="#324B4F"/><rect y="12" width="175" height="8" fill="#324B4F"/>
      <text x="87" y="14" text-anchor="middle" fill="#FFFFFF" font-size="9" font-weight="700">site_settings &amp; media_assets</text>
      <text x="8" y="36" fill="#233739" font-size="8">site_settings: public &amp; private</text>
      <text x="8" y="49" fill="#5A6C6E" font-size="8">media_assets: verified uploads</text>
      <text x="8" y="61" fill="#5A6C6E" font-size="8">RLS enforced on all ${stats.tableCount} tables</text>
    </g>

    <!-- Connector Lines -->
    <line x1="167" y1="56" x2="205" y2="56" stroke="#0B4A4F" stroke-width="1.4"/>
    <line x1="360" y1="56" x2="398" y2="56" stroke="#0B4A4F" stroke-width="1.4"/>
    <line x1="172" y1="160" x2="205" y2="160" stroke="#A87E38" stroke-width="1.5"/>
    <text x="188" y="153" text-anchor="middle" fill="#8D6826" font-size="7.5">1:N</text>
    <line x1="380" y1="160" x2="415" y2="160" stroke="#0B4A4F" stroke-width="1.4"/>
    <line x1="570" y1="160" x2="600" y2="160" stroke="#0B4A4F" stroke-width="1.2" stroke-dasharray="3,2"/>
    <line x1="97" y1="228" x2="97" y2="196" stroke="#7A2E2E" stroke-width="1.1" stroke-dasharray="3,2"/>
    <line x1="172" y1="262" x2="205" y2="262" stroke="#7A2E2E" stroke-width="1.4"/>
    <text x="188" y="255" text-anchor="middle" fill="#7A2E2E" font-size="7">RLS</text>
  </svg>`;

  const fig3SequenceSvg = `
  <svg viewBox="0 0 820 270" width="100%" xmlns="http://www.w3.org/2000/svg" font-family="Inter, Arial, sans-serif">
    <defs>
      <marker id="seqArr" markerWidth="7" markerHeight="7" refX="6" refY="3.5" orient="auto">
        <path d="M0,0.5 L6,3.5 L0,6.5 Z" fill="#0B4A4F"/>
      </marker>
      <marker id="seqRet" markerWidth="7" markerHeight="7" refX="6" refY="3.5" orient="auto">
        <path d="M0,0.5 L6,3.5 L0,6.5 Z" fill="#A87E38"/>
      </marker>
    </defs>
    <rect x="0" y="0" width="820" height="270" rx="10" fill="#FAF8F3" stroke="#E2DAC8" stroke-width="1"/>

    <!-- Lifelines -->
    <g font-size="9.5" font-weight="700" text-anchor="middle">
      <rect x="28" y="18" width="120" height="28" rx="5" fill="#0B2A2E"/>
      <text x="88" y="36" fill="#F6E5C1">Customer / Browser</text>
      <line x1="88" y1="46" x2="88" y2="250" stroke="#B6C6C5" stroke-width="1.5" stroke-dasharray="4,3"/>

      <rect x="228" y="18" width="130" height="28" rx="5" fill="#A87E38"/>
      <text x="293" y="36" fill="#FFFFFF">Turnstile Verify</text>
      <line x1="293" y1="46" x2="293" y2="250" stroke="#DEC9A2" stroke-width="1.5" stroke-dasharray="4,3"/>

      <rect x="438" y="18" width="140" height="28" rx="5" fill="#0B2A2E"/>
      <text x="508" y="36" fill="#F6E5C1">Cloudflare Worker</text>
      <line x1="508" y1="46" x2="508" y2="250" stroke="#B6C6C5" stroke-width="1.5" stroke-dasharray="4,3"/>

      <rect x="658" y="18" width="134" height="28" rx="5" fill="#324B4F"/>
      <text x="725" y="36" fill="#FFFFFF">Supabase + Gateways</text>
      <line x1="725" y1="46" x2="725" y2="250" stroke="#BFCACC" stroke-width="1.5" stroke-dasharray="4,3"/>
    </g>

    <!-- Steps -->
    <line x1="88" y1="74" x2="291" y2="74" stroke="#0B4A4F" stroke-width="1.5" marker-end="url(#seqArr)"/>
    <text x="190" y="68" text-anchor="middle" font-size="8.5" fill="#0B2A2E">1. Normalize BD phone + solve Turnstile widget</text>

    <line x1="293" y1="100" x2="90" y2="100" stroke="#A87E38" stroke-width="1.3" stroke-dasharray="4,2" marker-end="url(#seqRet)"/>
    <text x="190" y="94" text-anchor="middle" font-size="8.5" fill="#7A5A22">2. One-time Turnstile verification token</text>

    <line x1="88" y1="128" x2="506" y2="128" stroke="#0B4A4F" stroke-width="1.6" marker-end="url(#seqArr)"/>
    <text x="297" y="122" text-anchor="middle" font-size="8.5" fill="#0B2A2E">3. POST /api/orders/place (normalized 01XXXXXXXXX + token + proof)</text>

    <line x1="508" y1="156" x2="295" y2="156" stroke="#A87E38" stroke-width="1.4" marker-end="url(#seqRet)"/>
    <text x="400" y="150" text-anchor="middle" font-size="8.5" fill="#7A5A22">4. siteverify with TURNSTILE_SECRET_KEY</text>

    <line x1="508" y1="184" x2="723" y2="184" stroke="#0B4A4F" stroke-width="1.6" marker-end="url(#seqArr)"/>
    <text x="616" y="178" text-anchor="middle" font-size="8.5" fill="#0B2A2E">5. Recompute price + place_order_atomic() RPC</text>

    <line x1="508" y1="212" x2="723" y2="212" stroke="#0B4A4F" stroke-width="1.3" stroke-dasharray="3,2" marker-end="url(#seqArr)"/>
    <text x="616" y="206" text-anchor="middle" font-size="8.5" fill="#324B4F">6. Resend Email · SSLCommerz / Meta CAPI</text>

    <line x1="508" y1="238" x2="90" y2="238" stroke="#A87E38" stroke-width="1.6" stroke-dasharray="4,2" marker-end="url(#seqRet)"/>
    <text x="297" y="232" text-anchor="middle" font-size="8.5" fill="#7A5A22">7. 201 Created: orderNumber + server-verified totals + PDF link</text>
  </svg>`;

  const fig4CiCdSvg = `
  <svg viewBox="0 0 820 155" width="100%" xmlns="http://www.w3.org/2000/svg" font-family="Inter, Arial, sans-serif">
    <defs>
      <marker id="ciArr" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto">
        <path d="M0,1 L7,4 L0,7 Z" fill="#0B4A4F"/>
      </marker>
    </defs>
    <rect x="0" y="0" width="820" height="155" rx="10" fill="#FAF8F3" stroke="#E2DAC8" stroke-width="1"/>

    <g transform="translate(18,34)">
      <rect width="128" height="86" rx="7" fill="#FFFFFF" stroke="#0B4A4F" stroke-width="1.4"/>
      <rect width="128" height="22" rx="7" fill="#0B2A2E"/><rect y="14" width="128" height="8" fill="#0B2A2E"/>
      <text x="64" y="15" text-anchor="middle" fill="#F6E5C1" font-size="9" font-weight="700">1. GIT PUSH</text>
      <text x="64" y="45" text-anchor="middle" fill="#0B2A2E" font-size="9" font-weight="600">main branch</text>
      <text x="64" y="60" text-anchor="middle" fill="#5A6C6E" font-size="8">GitHub Actions</text>
      <text x="64" y="73" text-anchor="middle" fill="#5A6C6E" font-size="8">triggered automatically</text>
    </g>

    <line x1="146" y1="77" x2="174" y2="77" stroke="#0B4A4F" stroke-width="1.8" marker-end="url(#ciArr)"/>

    <g transform="translate(176,34)">
      <rect width="136" height="86" rx="7" fill="#FFFFFF" stroke="#0B4A4F" stroke-width="1.4"/>
      <rect width="136" height="22" rx="7" fill="#0B2A2E"/><rect y="14" width="136" height="8" fill="#0B2A2E"/>
      <text x="68" y="15" text-anchor="middle" fill="#F6E5C1" font-size="9" font-weight="700">2. VERIFY &amp; BUILD</text>
      <text x="68" y="45" text-anchor="middle" fill="#0B2A2E" font-size="9" font-weight="600">tsc + ${stats.testCount} tests</text>
      <text x="68" y="60" text-anchor="middle" fill="#5A6C6E" font-size="8">vite build (dist/)</text>
      <text x="68" y="73" text-anchor="middle" fill="#5A6C6E" font-size="8">Turnstile key fallback</text>
    </g>

    <line x1="312" y1="77" x2="340" y2="77" stroke="#0B4A4F" stroke-width="1.8" marker-end="url(#ciArr)"/>

    <g transform="translate(342,34)">
      <rect width="144" height="86" rx="7" fill="#FFFFFF" stroke="#A87E38" stroke-width="1.5"/>
      <rect width="144" height="22" rx="7" fill="#A87E38"/><rect y="14" width="144" height="8" fill="#A87E38"/>
      <text x="72" y="15" text-anchor="middle" fill="#FFFFFF" font-size="9" font-weight="700">3. DB MIGRATE</text>
      <text x="72" y="45" text-anchor="middle" fill="#5A4014" font-size="9" font-weight="600">IPv4 Session Pooler</text>
      <text x="72" y="60" text-anchor="middle" fill="#7A5A22" font-size="8">${stats.migrationCount} SQL migrations</text>
      <text x="72" y="73" text-anchor="middle" fill="#7A5A22" font-size="8">Port 5432 · sslmode=require</text>
    </g>

    <line x1="486" y1="77" x2="514" y2="77" stroke="#0B4A4F" stroke-width="1.8" marker-end="url(#ciArr)"/>

    <g transform="translate(516,34)">
      <rect width="132" height="86" rx="7" fill="#FFFFFF" stroke="#0B4A4F" stroke-width="1.4"/>
      <rect width="132" height="22" rx="7" fill="#324B4F"/><rect y="14" width="132" height="8" fill="#324B4F"/>
      <text x="66" y="15" text-anchor="middle" fill="#FFFFFF" font-size="9" font-weight="700">4. HEALTH PROBE</text>
      <text x="66" y="45" text-anchor="middle" fill="#0B2A2E" font-size="9" font-weight="600">db:health check</text>
      <text x="66" y="60" text-anchor="middle" fill="#5A6C6E" font-size="8">Verify RLS &amp; grants</text>
      <text x="66" y="73" text-anchor="middle" fill="#5A6C6E" font-size="8">Abort on 42501 error</text>
    </g>

    <line x1="648" y1="77" x2="674" y2="77" stroke="#0B4A4F" stroke-width="1.8" marker-end="url(#ciArr)"/>

    <g transform="translate(676,34)">
      <rect width="126" height="86" rx="7" fill="#FBF6EA" stroke="#A87E38" stroke-width="1.5"/>
      <rect width="126" height="22" rx="7" fill="#0B2A2E"/><rect y="14" width="126" height="8" fill="#0B2A2E"/>
      <text x="63" y="15" text-anchor="middle" fill="#F6E5C1" font-size="9" font-weight="700">5. CF DEPLOY</text>
      <text x="63" y="45" text-anchor="middle" fill="#0B2A2E" font-size="9" font-weight="600">wrangler deploy</text>
      <text x="63" y="60" text-anchor="middle" fill="#6F511A" font-size="8">keep_vars: true</text>
      <text x="63" y="73" text-anchor="middle" fill="#6F511A" font-size="8">Preserves live secrets</text>
    </g>
  </svg>`;

  const migrationRows = stats.migrations
    .map(
      (f, idx) => `
      <tr>
        <td class="mono">${String(idx + 1).padStart(2, '0')}</td>
        <td class="mono">${f}</td>
        <td>${
          f.includes('system_logs')
            ? 'Super Admin system_logs table, indexes, RLS &amp; service_role grants'
            : f.includes('grant_service_role')
              ? 'Explicit table/sequence privileges for service_role &amp; authenticated'
              : f.includes('anon_rls_helper')
                ? 'EXECUTE grants for RLS helper functions'
                : f.includes('admin_access')
                  ? 'Hardened admin verification &amp; lookup'
                  : f.includes('super_admin_bootstrap')
                    ? 'Single-use initial Super Admin initialization RPC'
                    : f.includes('manual_payment')
                      ? 'MFS receipt proof storage path &amp; verification columns'
                      : f.includes('atomic_product')
                        ? 'save_product_atomic() transactional inventory RPC'
                        : f.includes('rls_customer_admin')
                          ? 'Strict row-level isolation for customers vs admins'
                          : f.includes('production_readiness')
                            ? 'payment_transactions, email_logs, media_assets, analytics RPCs'
                            : f.includes('trigger_functions')
                              ? 'Security-hardened search_path trigger functions'
                              : f.includes('updated_at')
                                ? 'Automatic updated_at triggers &amp; constraints'
                                : f.includes('fk_constraints')
                                  ? 'Foreign keys &amp; performance indexes'
                                  : f.includes('security_and_scalability')
                                    ? 'Rate limit, order integrity &amp; tracking hardening'
                                    : f.includes('fuglu_master')
                                      ? 'Master catalog, promo &amp; CMS configuration extensions'
                                      : f.includes('foundation_recovery')
                                        ? 'Recovery checks &amp; baseline DDL consistency'
                                        : 'Core schema: categories, products, orders, customers, admins'
        }</td>
      </tr>`
    )
    .join('');

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>DP Fashion — System Architecture &amp; Operations Manual</title>
<style>
  @page {
    size: A4 portrait;
    margin: 14mm 13mm 15mm 13mm;
  }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    padding: 0;
    font-family: Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif;
    color: #1A2B2E;
    background: #FFFFFF;
    font-size: 8.6pt;
    line-height: 1.42;
  }
  .cover {
    background: linear-gradient(145deg, #0B2A2E 0%, #0E3B40 58%, #071D20 100%);
    color: #F6F2EA;
    border-radius: 12px;
    padding: 46px 38px 38px 38px;
    min-height: 258mm;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    position: relative;
    overflow: hidden;
    page-break-after: always;
  }
  .cover-accent-bar {
    position: absolute;
    top: 0; left: 0; right: 0;
    height: 6px;
    background: linear-gradient(90deg, #C89B54, #F0D59C, #A87E38);
  }
  .cover-badge {
    display: inline-block;
    border: 1px solid rgba(200,155,84,0.55);
    color: #F0D59C;
    font-size: 8.5pt;
    letter-spacing: 0.2em;
    text-transform: uppercase;
    padding: 5px 12px;
    border-radius: 99px;
    margin-bottom: 18px;
  }
  .cover h1 {
    font-size: 30pt;
    line-height: 1.12;
    margin: 0 0 12px 0;
    color: #FFFFFF;
    font-weight: 800;
    letter-spacing: -0.02em;
  }
  .cover h1 span { color: #E8C784; }
  .cover-sub {
    font-size: 12pt;
    color: #D2DFDE;
    max-width: 520px;
    margin: 0 0 28px 0;
    line-height: 1.5;
  }
  .stats-grid {
    display: grid;
    grid-template-columns: repeat(4, 1fr);
    gap: 12px;
    margin-top: 22px;
  }
  .stat-card {
    background: rgba(255,255,255,0.07);
    border: 1px solid rgba(200,155,84,0.35);
    border-radius: 8px;
    padding: 14px 12px;
    text-align: center;
  }
  .stat-num {
    font-size: 20pt;
    font-weight: 800;
    color: #F0D59C;
    font-variant-numeric: tabular-nums;
  }
  .stat-lbl {
    font-size: 7.5pt;
    letter-spacing: 0.12em;
    text-transform: uppercase;
    color: #BFD0CF;
    margin-top: 3px;
  }
  .cover-footer {
    border-top: 1px solid rgba(200,155,84,0.3);
    padding-top: 16px;
    display: flex;
    justify-content: space-between;
    font-size: 8.5pt;
    color: #BDD0CF;
  }
  h2 {
    font-size: 14.5pt;
    color: #0B2A2E;
    margin: 0 0 8px 0;
    padding-bottom: 5px;
    border-bottom: 2px solid #C89B54;
    display: flex;
    align-items: baseline;
    gap: 8px;
  }
  .sec-num {
    color: #A87E38;
    font-size: 10pt;
    font-weight: 700;
    letter-spacing: 0.1em;
    text-transform: uppercase;
  }
  h3 {
    font-size: 10.5pt;
    color: #0B4A4F;
    margin: 13px 0 5px 0;
  }
  p { margin: 4px 0 7px 0; }
  .section { margin-bottom: 12px; page-break-inside: avoid; }
  .page-break { page-break-before: always; }
  .fig-box {
    margin: 7px 0 9px 0;
    page-break-inside: avoid;
  }
  .fig-caption {
    font-size: 7.5pt;
    color: #5A6C6E;
    text-align: center;
    margin-top: 3px;
    font-style: italic;
  }
  table {
    width: 100%;
    border-collapse: collapse;
    margin: 4px 0 7px 0;
    font-size: 7.6pt;
  }
  th {
    background: #0B2A2E;
    color: #F6E5C1;
    text-align: left;
    padding: 4px 6px;
    font-weight: 600;
    font-size: 7.4pt;
    letter-spacing: 0.03em;
  }
  td {
    border-bottom: 1px solid #E4DDD0;
    padding: 3.2px 6px;
    vertical-align: top;
  }
  tr:nth-child(even) td { background: #FAF8F3; }
  .mono { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 7.5pt; }
  .pill {
    display: inline-block;
    padding: 1px 6px;
    border-radius: 4px;
    font-size: 7pt;
    font-weight: 700;
    text-transform: uppercase;
  }
  .pill-all { background: #E3F4EE; color: #165B43; border: 1px solid #B5DFCF; }
  .pill-super { background: #FBF1DA; color: #7C5412; border: 1px solid #E5C88B; }
  .pill-warn { background: #FDECEA; color: #8A241E; border: 1px solid #F0B5B0; }
  .callout {
    background: #FAF6EC;
    border-left: 3.5px solid #C89B54;
    padding: 8px 12px;
    border-radius: 0 6px 6px 0;
    margin: 8px 0;
    font-size: 8.3pt;
  }
  .callout-danger {
    background: #FDF3F2;
    border-left: 3.5px solid #B33930;
  }
  .two-col {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 12px;
  }
  .card {
    border: 1px solid #E2DAC8;
    border-radius: 7px;
    padding: 7px 9px;
    background: #FFFFFF;
  }
  .toc-grid {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 8px 18px;
    margin-top: 8px;
  }
  .toc-item {
    display: flex;
    justify-content: space-between;
    border-bottom: 1px dotted #C89B54;
    padding: 4px 0;
    font-size: 8.8pt;
  }
  .toc-item strong { color: #0B2A2E; }
  .toc-item span { color: #A87E38; font-weight: 700; }
  ul.tight { margin: 3px 0 4px 14px; padding: 0; font-size: 7.8pt; }
  ul.tight li { margin-bottom: 2px; }
  pre.code {
    background: #0F2326;
    color: #D9EFE9;
    padding: 8px 10px;
    border-radius: 6px;
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    font-size: 7.4pt;
    overflow-wrap: break-word;
    white-space: pre-wrap;
    margin: 5px 0 8px 0;
  }
  .mini-footer {
    margin-top: 12px;
    padding-top: 6px;
    border-top: 1px solid #E2DAC8;
    font-size: 7.3pt;
    color: #6B7B7D;
    display: flex;
    justify-content: space-between;
  }
</style>
</head>
<body>

  <!-- PAGE 1: COVER -->
  <div class="cover">
    <div class="cover-accent-bar"></div>
    <div>
      <div class="cover-badge">DP Fashion · New Digital Point</div>
      <h1>System Architecture &amp;<br/><span>Operations Manual</span></h1>
      <p class="cover-sub">
        Complete engineering blueprint, security model, Admin CMS operator guide,
        database schema reference, Cloudflare &amp; Supabase deployment checklist,
        and troubleshooting handbook.
      </p>

      <div class="stats-grid">
        <div class="stat-card">
          <div class="stat-num">${stats.tableCount}</div>
          <div class="stat-lbl">DB Tables</div>
        </div>
        <div class="stat-card">
          <div class="stat-num">${stats.cmsTabsCount}</div>
          <div class="stat-lbl">CMS Tabs</div>
        </div>
        <div class="stat-card">
          <div class="stat-num">${stats.migrationCount}</div>
          <div class="stat-lbl">SQL Migrations</div>
        </div>
        <div class="stat-card">
          <div class="stat-num">${stats.testCount}</div>
          <div class="stat-lbl">Automated Tests</div>
        </div>
      </div>
    </div>

    <div>
      <div style="background: rgba(255,255,255,0.06); border: 1px solid rgba(255,255,255,0.14); border-radius: 8px; padding: 14px 18px; margin-bottom: 18px; font-size: 8.6pt; color: #DCE8E7;">
        <strong style="color:#F0D59C;">Production Release Highlights:</strong>
        Flexible Bangladesh phone normalization (01 / 8801 / +8801 &amp; Bengali digits),
        interactive tactile CMS panels with reduced-motion accessibility,
        build-time Turnstile fallback + <code>keep_vars: true</code> safe Cloudflare deploys,
        unified <strong>Clients &amp; Purchase History</strong> tab, and Super Admin-only
        <strong>System Logs &amp; Traffic</strong> audit stream.
      </div>
      <div class="cover-footer">
        <span>Document ID: DPF-OPS-2026-V2</span>
        <span>Generated: ${generatedDate}</span>
        <span>Classification: Internal Operations</span>
      </div>
    </div>
  </div>

  <!-- PAGE 2: TOC & SYSTEM OVERVIEW -->
  <div class="section">
    <h2><span class="sec-num">00</span> Table of Contents &amp; Executive Overview</h2>
    <div class="toc-grid">
      <div class="toc-item"><strong>01. System Architecture &amp; Tech Stack</strong><span>Page 2</span></div>
      <div class="toc-item"><strong>02. Repository Structure Map</strong><span>Page 3</span></div>
      <div class="toc-item"><strong>03. Admin CMS Tabs &amp; RBAC Matrix</strong><span>Page 3</span></div>
      <div class="toc-item"><strong>04. Database Schema, ER &amp; RPCs</strong><span>Page 4</span></div>
      <div class="toc-item"><strong>05. SQL Migration Checklist (${stats.migrationCount})</strong><span>Page 5</span></div>
      <div class="toc-item"><strong>06. Checkout, Phone &amp; Security Flow</strong><span>Page 5</span></div>
      <div class="toc-item"><strong>07. Cloudflare &amp; Environment Secrets</strong><span>Page 6</span></div>
      <div class="toc-item"><strong>08. CI/CD, Pooler, DB Access &amp; AI Setup</strong><span>Page 7</span></div>
      <div class="toc-item"><strong>09. Troubleshooting Matrix</strong><span>Page 8</span></div>
      <div class="toc-item"><strong>10. Operational Runbook Checklist</strong><span>Page 8</span></div>
    </div>
  </div>

  <div class="section">
    <h2><span class="sec-num">01</span> System Architecture &amp; Technology Stack</h2>
    <p>
      DP Fashion runs as a bilingual (<code>bn</code>/<code>en</code>) React 19 single-page storefront backed by a
      serverless Cloudflare Worker edge API layer (<code>workers/index.ts</code>) and Supabase PostgreSQL with
      row-level security (RLS). All privileged writes, secret keys, payment verification, AI agent calls, and
      audit log queries execute strictly server-side inside the Worker.
    </p>
    <div class="fig-box">
      ${fig1ArchitectureSvg}
      <div class="fig-caption">Figure 1 — End-to-end DP Fashion architecture spanning Client SPA, Cloudflare Edge Worker, Supabase PostgreSQL/Storage, and server-side external gateways.</div>
    </div>

    <table>
      <thead>
        <tr><th style="width:24%;">Layer</th><th style="width:30%;">Technology</th><th>Role &amp; Security Boundary</th></tr>
      </thead>
      <tbody>
        <tr><td>Frontend UI</td><td>React 19, Vite 8, Tailwind CSS 4, TypeScript</td><td>Responsive storefront, bilingual i18n, tactile CMS controls, client phone normalization.</td></tr>
        <tr><td>Edge API &amp; SSR</td><td>Cloudflare Workers (<code>wrangler.jsonc</code>)</td><td>API routing, dynamic SEO HTML injection, rate limiting, PDF invoices, RBAC checks.</td></tr>
        <tr><td>Database &amp; Auth</td><td>Supabase PostgreSQL + Auth + Storage</td><td>${stats.tableCount} RLS-protected tables, atomic checkout/inventory RPCs, Google &amp; Email Auth, private proof bucket.</td></tr>
        <tr><td>Bot Protection</td><td>Cloudflare Turnstile</td><td>Client widget (with Vite build fallback) verified server-side via <code>TURNSTILE_SECRET_KEY</code>.</td></tr>
        <tr><td>Payments &amp; Comms</td><td>SSLCommerz, Manual MFS, COD, Resend</td><td>Server-side price validation, idempotent callbacks, automated invoice &amp; receipt emails.</td></tr>
        <tr><td>AI &amp; Analytics</td><td>Gemini API (<code>@google/genai</code>), Meta CAPI</td><td>Agent A (CMS assistant) &amp; Agent B (customer concierge), server-side conversion dedupe.</td></tr>
        <tr><td>Testing &amp; Docs</td><td>Node test runner + <code>tsx</code>, Playwright Core</td><td>${stats.testCount} automated unit/integration/security tests and automated A4 PDF manual generation.</td></tr>
      </tbody>
    </table>
  </div>

  <!-- PAGE 3: REPO MAP & CMS MATRIX -->
  <div class="page-break"></div>
  <div class="section">
    <h2><span class="sec-num">02</span> Repository Structure Map</h2>
    <div class="two-col">
      <div class="card">
        <h3 style="margin-top:0;">Frontend (<code>src/</code>)</h3>
        <ul class="tight">
          <li><code>src/components/AdminPortal.tsx</code> — 12-tab CMS shell &amp; RBAC guard</li>
          <li><code>src/components/admin/AdminClientsSection.tsx</code> — Unified clients directory</li>
          <li><code>src/components/admin/AdminSystemLogsSection.tsx</code> — Super Admin log feed</li>
          <li><code>src/components/admin/AdminOrdersSection.tsx</code> — Orders, tickets, proofs</li>
          <li><code>src/components/CheckoutModal.tsx</code> — Normalized BD checkout + Turnstile</li>
          <li><code>src/lib/phone.ts</code> — Bengali numeral &amp; BD mobile normalizer</li>
          <li><code>src/lib/clientsHistory.ts</code> — Pure guest + registered dedupe merger</li>
          <li><code>src/lib/csvExport.ts</code> — Formula-safe CSV exports</li>
        </ul>
      </div>
      <div class="card">
        <h3 style="margin-top:0;">Edge Worker &amp; Ops (<code>workers/</code>, <code>supabase/</code>)</h3>
        <ul class="tight">
          <li><code>workers/index.ts</code> — Main router, RBAC, clients &amp; system logs APIs</li>
          <li><code>workers/ordersApi.ts</code> — Atomic order placement, tracking, PDF invoice</li>
          <li><code>workers/adminApi.ts</code> — Authenticated admin CRUD &amp; DB reconcile</li>
          <li><code>workers/agentA.ts</code> &amp; <code>workers/agentB.ts</code> — Server-side Gemini agents</li>
          <li><code>workers/sslcommerz.ts</code> — Payment callback &amp; verification</li>
          <li><code>supabase/migrations/</code> — ${stats.migrationCount} ordered SQL schema files</li>
          <li><code>scripts/check-db-health.ts</code> — Live grant &amp; RPC health probe</li>
          <li><code>scripts/generate-system-manual-pdf.mjs</code> — Regenerates this PDF</li>
        </ul>
      </div>
    </div>
  </div>

  <div class="section">
    <h2><span class="sec-num">03</span> Admin CMS Tabs &amp; Role-Based Access Control (RBAC)</h2>
    <p>
      Both UI visibility and server-side Worker endpoints enforce database-backed RBAC via the <code>admins</code> table
      (<code>admin</code> vs <code>super_admin</code>). Standard <code>admin</code> users attempting to call Super Admin
      routes receive HTTP <strong>403 Forbidden</strong> and are redirected cleanly to <em>Orders &amp; Inbox</em>.
    </p>
    <table>
      <thead>
        <tr><th style="width:4%;">#</th><th style="width:24%;">CMS Tab</th><th style="width:15%;">Access</th><th>Primary Capabilities &amp; Backend Route</th></tr>
      </thead>
      <tbody>
        <tr><td>01</td><td><strong>Orders &amp; Inbox</strong></td><td><span class="pill pill-all">All Staff</span></td><td>Fulfillment queue, status updates, MFS proof inspection, PDF invoice, tickets &amp; email logs (<code>/api/admin/orders</code>).</td></tr>
        <tr><td>02</td><td><strong>Clients &amp; History</strong></td><td><span class="pill pill-all">All Staff</span></td><td>Merges registered profiles &amp; guest orders by normalized BD phone/email; excludes cancelled totals; CSV export (<code>/api/admin/clients-history</code>).</td></tr>
        <tr><td>03</td><td><strong>Analytics &amp; Reports</strong></td><td><span class="pill pill-all">All Staff</span></td><td>Date-range revenue, top products, 1st-party visitor/session metrics &amp; print report (<code>/api/admin/analytics-report</code>).</td></tr>
        <tr><td>04</td><td><strong>Site, Logo &amp; FAQ</strong></td><td><span class="pill pill-all">All Staff</span></td><td>Bilingual hero copy, brand crest, policies, FAQ items, live draft preview &amp; CMS versions.</td></tr>
        <tr><td>05</td><td><strong>Categories &amp; Products</strong></td><td><span class="pill pill-all">All Staff</span></td><td>Category tree, variants, colors, atomic stock sync via <code>save_product_atomic()</code>, image uploads.</td></tr>
        <tr><td>06</td><td><strong>Promo Codes &amp; Funnels</strong></td><td><span class="pill pill-all">All Staff</span></td><td>Discount rules, usage limits, landing funnel pages &amp; conversion routing.</td></tr>
        <tr><td>07</td><td><strong>Payment Config</strong></td><td><span class="pill pill-super">Super Admin</span></td><td>Toggle COD, bKash, Nagad, Rocket, Card (SSLCommerz) &amp; store receiving numbers.</td></tr>
        <tr><td>08</td><td><strong>Tracking, GA4 &amp; CAPI</strong></td><td><span class="pill pill-super">Super Admin</span></td><td>Meta Pixel ID, GA4 Measurement ID, GTM container, Stape URL &amp; CAPI config.</td></tr>
        <tr><td>09</td><td><strong>SEO &amp; Search Console</strong></td><td><span class="pill pill-super">Super Admin</span></td><td>Catalog SEO audit, canonical meta defaults, sitemap &amp; robots controls.</td></tr>
        <tr><td>10</td><td><strong>Admin Roles &amp; RBAC</strong></td><td><span class="pill pill-super">Super Admin</span></td><td>Grant, demote, or revoke staff accounts via <code>manage_admin_account()</code> (protects last Super Admin).</td></tr>
        <tr><td>11</td><td><strong>AI &amp; Agents</strong></td><td><span class="pill pill-super">Super Admin</span></td><td>Agent A CMS console, approval guardrails, Agent B concierge permissions &amp; Worker test probe.</td></tr>
        <tr><td>12</td><td><strong>System Logs &amp; Traffic</strong></td><td><span class="pill pill-super">Super Admin</span></td><td>Chronological audit feed aggregating <code>system_logs</code>, analytics, payments, emails, SMS &amp; tickets (<code>/api/admin/system-logs</code>).</td></tr>
      </tbody>
    </table>
    <div class="callout">
      <strong>Tactile CMS UI &amp; Accessibility:</strong> All KPI cards and CMS panels use <code>.dp-tactile-card</code> and
      <code>.dp-tactile-panel</code> for subtle lift, accent border highlight, and micro-pulse feedback on hover/focus/tap.
      Motion is automatically disabled for users with <code>@media (prefers-reduced-motion: reduce)</code> enabled.
    </div>
  </div>

  <!-- PAGE 4: DATABASE SCHEMA & ER DIAGRAM -->
  <div class="page-break"></div>
  <div class="section">
    <h2><span class="sec-num">04</span> Database Schema, ER Diagram &amp; Atomic RPCs</h2>
    <p>
      PostgreSQL hosts <strong>${stats.tableCount}</strong> tables under the <code>public</code> schema. Row-Level Security (RLS)
      is enabled across tables, and privileged mutations run through <code>service_role</code> or strictly scoped
      <code>SECURITY DEFINER</code> RPC functions with locked <code>search_path</code>.
    </p>
    <div class="fig-box">
      ${fig2ErSvg}
      <div class="fig-caption">Figure 2 — Core DP Fashion Entity-Relationship (ER) diagram highlighting catalog, order lifecycle, RBAC governance, and the new Super Admin-only system_logs table.</div>
    </div>

    <table>
      <thead>
        <tr><th style="width:28%;">Table Name</th><th style="width:20%;">Access Level</th><th>Purpose</th></tr>
      </thead>
      <tbody>
        <tr><td class="mono">categories, products, product_stock</td><td>Public read / Staff write</td><td>Hierarchical catalog, variants, colors &amp; atomic stock ledger.</td></tr>
        <tr><td class="mono">orders, order_tracking</td><td>Owner/Phone / Staff</td><td>Full orders &amp; stripped tracking projection synced via trigger.</td></tr>
        <tr><td class="mono">customers, wishlists</td><td>Owner / Staff read</td><td>Registered customer profiles &amp; persistent saved items.</td></tr>
        <tr><td class="mono">promo_codes, promo_pages</td><td>Public active / Staff</td><td>Coupon rules and campaign landing pages.</td></tr>
        <tr><td class="mono">payment_transactions</td><td>Worker / Staff read</td><td>Gateway transaction log, idempotency keys &amp; verification state.</td></tr>
        <tr><td class="mono">email_logs, support_tickets</td><td>Worker / Staff</td><td>Transactional email audit trail &amp; contact/Agent B escalations.</td></tr>
        <tr><td class="mono">site_analytics_events</td><td>Worker write / Staff</td><td>First-party page views, sessions &amp; device summaries.</td></tr>
        <tr><td class="mono">site_settings, media_assets</td><td>Public subset / Admin</td><td>CMS copy, payment toggles, SEO config &amp; verified uploads.</td></tr>
        <tr><td class="mono">admins</td><td>RBAC Core</td><td>Authoritative staff registry (<code>admin</code> | <code>super_admin</code>).</td></tr>
        <tr><td class="mono"><strong>system_logs</strong> (NEW)</td><td><span class="pill pill-super">Super Admin Only</span></td><td>Unified inbound/outbound API, security, order, comms &amp; system audit log.</td></tr>
      </tbody>
    </table>

    <h3>Key PostgreSQL RPC Functions</h3>
    <table>
      <thead><tr><th style="width:34%;">RPC Function</th><th>Behavior &amp; Safety Guarantee</th></tr></thead>
      <tbody>
        <tr><td class="mono">is_dp_admin() / is_dp_super_admin()</td><td>Boolean RLS helpers verified against <code>public.admins</code> using <code>auth.uid()</code>.</td></tr>
        <tr><td class="mono">place_order_atomic(...)</td><td>Validates stock, computes totals server-side, deducts inventory &amp; inserts order atomically.</td></tr>
        <tr><td class="mono">save_product_atomic(...)</td><td>Creates/updates product and synchronizes <code>product_stock</code> rows inside one transaction.</td></tr>
        <tr><td class="mono">initialize_first_super_admin()</td><td>Bootstraps the very first Super Admin only when <code>admins</code> is empty.</td></tr>
        <tr><td class="mono">manage_admin_account(...)</td><td>Upserts/deletes staff roles while refusing to remove or demote the last Super Admin.</td></tr>
        <tr><td class="mono">get_admin_order_analytics() / get_analytics_summary()</td><td>Aggregates revenue, order statuses, repeat buyers, and traffic across date windows.</td></tr>
      </tbody>
    </table>
  </div>

  <!-- PAGE 5: MIGRATIONS & CHECKOUT SEQUENCE -->
  <div class="page-break"></div>
  <div class="section">
    <h2><span class="sec-num">05</span> SQL Migration Checklist (${stats.migrationCount} Ordered Files)</h2>
    <p>
      Run migrations strictly in filename order. Automated CI checks confirm balanced <code>$$</code> quoting,
      required DDL symbols, RLS enablement, and explicit <code>service_role</code> table/sequence grants.
    </p>
    <table>
      <thead><tr><th style="width:5%;">#</th><th style="width:49%;">Migration File</th><th>Summary</th></tr></thead>
      <tbody>${migrationRows}</tbody>
    </table>
  </div>

  <div class="section">
    <h2><span class="sec-num">06</span> Checkout, Bangladesh Phone &amp; Security Sequence</h2>
    <p>
      All phone inputs convert Bengali numerals (<code>০–৯</code> → <code>0–9</code>) and accept three formats:
      <strong>11-digit</strong> (<code>01XXXXXXXXX</code>), <strong>13-digit</strong> (<code>8801XXXXXXXXX</code>),
      and <strong>+88 international</strong> (<code>+8801XXXXXXXXX</code>). Valid inputs normalize to canonical
      <code>01XXXXXXXXX</code> before saving, order tracking verification, invoice PDF authorization, and client merging.
    </p>
    <div class="fig-box">
      ${fig3SequenceSvg}
      <div class="fig-caption">Figure 3 — Verified checkout sequence enforcing Turnstile bot validation, phone normalization, server-side price recalculation, atomic order placement, and downstream notifications.</div>
    </div>
  </div>

  <!-- PAGE 6: CLOUDFLARE & SECRETS -->
  <div class="page-break"></div>
  <div class="section">
    <h2><span class="sec-num">07</span> Cloudflare Workers Configuration &amp; Environment Secrets</h2>
    <p>
      Deployments are defined in <code>wrangler.jsonc</code>. Top-level <code>"keep_vars": true</code> ensures
      Git-triggered deployments preserve Dashboard-configured runtime variables and encrypted secrets instead of
      wiping them on every push.
    </p>
    <div class="callout callout-danger">
      <strong>Critical Security Rule — Zero Secrets in Build Variables:</strong>
      Never place <code>SUPABASE_SERVICE_ROLE_KEY</code>, <code>TURNSTILE_SECRET_KEY</code>,
      <code>GEMINI_API_KEY</code>, <code>SSLCZ_STORE_PASSWD</code>, or <code>RESEND_API_KEY</code>
      in <code>VITE_*</code> variables or Cloudflare <em>Build Variables</em>. Vite embeds every <code>VITE_*</code>
      value into public browser bundles. Save all secrets strictly as <strong>Worker Runtime Secrets</strong>.
    </div>

    <table>
      <thead>
        <tr><th style="width:28%;">Variable Name</th><th style="width:20%;">Where to Set</th><th style="width:14%;">Visibility</th><th>Purpose</th></tr>
      </thead>
      <tbody>
        <tr><td class="mono">VITE_SUPABASE_URL</td><td>CF Build Variable</td><td>Public</td><td>Supabase project REST &amp; Auth base URL.</td></tr>
        <tr><td class="mono">VITE_SUPABASE_ANON_KEY</td><td>CF Build Variable</td><td>Public (RLS)</td><td>Browser anon key restricted strictly by PostgreSQL RLS.</td></tr>
        <tr><td class="mono">VITE_TURNSTILE_SITE_KEY</td><td>CF Build Variable</td><td>Public</td><td>Primary Turnstile widget site key (falls back to <code>TURNSTILE_SITE_KEY</code> in <code>vite.config.ts</code>).</td></tr>
        <tr><td class="mono">SUPABASE_URL</td><td>Worker Var &amp; GH Secret</td><td>Server</td><td>Edge Worker &amp; post-migration health probe URL.</td></tr>
        <tr><td class="mono">SUPABASE_SERVICE_ROLE_KEY</td><td>Worker Runtime Secret</td><td><strong>Encrypted</strong></td><td>Privileged DB writes, RLS bypass for server-verified ops &amp; log reads.</td></tr>
        <tr><td class="mono">TURNSTILE_SECRET_KEY</td><td>Worker Runtime Secret</td><td><strong>Encrypted</strong></td><td>Verifies client bot-check token via Cloudflare <code>siteverify</code>.</td></tr>
        <tr><td class="mono">GEMINI_API_KEY</td><td>Worker Runtime Secret</td><td><strong>Encrypted</strong></td><td>Powers Agent A (CMS automation) and Agent B (customer concierge).</td></tr>
        <tr><td class="mono">SSLCZ_STORE_ID / PASSWD</td><td>Worker Runtime Secret</td><td><strong>Encrypted</strong></td><td>Activates live card &amp; gateway checkout via SSLCommerz.</td></tr>
        <tr><td class="mono">RESEND_API_KEY / EMAIL_FROM</td><td>Worker Runtime Secret</td><td><strong>Encrypted</strong></td><td>Sends transactional order &amp; payment confirmation emails.</td></tr>
        <tr><td class="mono">META_CAPI_ACCESS_TOKEN</td><td>Worker Runtime Secret</td><td><strong>Encrypted</strong></td><td>Server-side Meta Purchase event deduplication.</td></tr>
        <tr><td class="mono">ALLOWED_ORIGINS / APP_URL</td><td>Worker Runtime Var</td><td>Server</td><td>Strict CORS origin allowlist &amp; canonical links.</td></tr>
      </tbody>
    </table>

    <h3>Safe <code>wrangler.jsonc</code> Checklist</h3>
    <pre class="code">{
  "name": "dp-studio-store-front",
  "keep_vars": true,
  "main": "workers/index.ts",
  "assets": { "directory": "./dist", "binding": "ASSETS" }
}</pre>
  </div>

  <!-- PAGE 7: CI/CD, POOLER, DB ACCESS & AI SETUP -->
  <div class="page-break"></div>
  <div class="section">
    <h2><span class="sec-num">08</span> CI/CD Pipeline, Supabase Setup, DB Access &amp; AI Agents</h2>
    <div class="fig-box">
      ${fig4CiCdSvg}
      <div class="fig-caption">Figure 4 — Automated GitHub Actions pipeline applying Supabase migrations over IPv4 Session Pooler, verifying health probes, and deploying Cloudflare Workers safely.</div>
    </div>

    <div class="two-col">
      <div class="card">
        <h3 style="margin-top:0;">GitHub IPv4 Session Pooler Setup</h3>
        <p>GitHub Actions runners use IPv4 networking. Direct Supabase DB hosts are IPv6-only on newer projects, so always configure the <strong>Session Pooler URI</strong> (port <code>5432</code>):</p>
        <pre class="code">postgresql://postgres.&lt;ref&gt;:&lt;PASS&gt;@
  aws-0-&lt;region&gt;.pooler.supabase.com:5432/
  postgres?sslmode=require</pre>
        <ul class="tight">
          <li>Store as GitHub Secret <code>SUPABASE_DB_URL</code>.</li>
          <li>Set GitHub Secret <code>SUPABASE_URL</code> for the post-migration health probe.</li>
          <li>Run locally anytime: <code>npm run db:migrate:dry-run</code> and <code>npm run db:health</code>.</li>
        </ul>
      </div>

      <div class="card">
        <h3 style="margin-top:0;">AI Agent A &amp; Agent B Setup</h3>
        <p>Both AI assistants route exclusively through Worker endpoints (<code>/api/agent-a</code> and <code>/api/agent-b</code>). Zero keys exist in browser storage or CMS tables.</p>
        <ul class="tight">
          <li>Add <code>GEMINI_API_KEY</code> as a Cloudflare Worker Runtime Secret.</li>
          <li>Use CMS Tab <strong>AI &amp; Agents</strong> → <em>Test Gemini Worker</em> to verify connectivity.</li>
          <li>Keep <em>Require approval for high-risk commands</em> enabled for Agent A.</li>
          <li>Agent B automatically escalates unresolved chats to <code>support_tickets</code>.</li>
        </ul>
      </div>
    </div>

    <h3>Direct Database Super Admin &amp; Client Management</h3>
    <p>
      If you need to inspect or grant staff access directly in the Supabase SQL Editor (for example during initial
      onboarding or emergency recovery), copy the user's UUID from <strong>Authentication → Users</strong> and run:
    </p>
    <pre class="code">-- Promote an existing Auth user to Super Admin
INSERT INTO public.admins (uid, email, role)
VALUES ('&lt;auth-user-uuid&gt;', 'owner@dpfashion.com', 'super_admin')
ON CONFLICT (uid) DO UPDATE SET role = 'super_admin', email = EXCLUDED.email;

-- Verify grants if PostgreSQL ever returns code 42501
GRANT USAGE ON SCHEMA public TO service_role;
GRANT ALL ON ALL TABLES IN SCHEMA public TO service_role;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO service_role;
NOTIFY pgrst, 'reload schema';</pre>
    <p>
      For daily client lookups, staff should use the CMS <strong>Clients &amp; History</strong> tab rather than raw SQL —
      it automatically merges guest and registered orders by normalized Bangladesh phone numbers and exports clean CSV reports.
    </p>
  </div>

  <!-- PAGE 8: TROUBLESHOOTING MATRIX -->
  <div class="page-break"></div>
  <div class="section">
    <h2><span class="sec-num">09</span> Troubleshooting Matrix</h2>
    <p>
      Always check the Super Admin <strong>System Logs &amp; Traffic</strong> tab first when investigating live incidents.
      Filter by category (<em>Traffic</em>, <em>Orders &amp; Payments</em>, <em>Email &amp; SMS</em>, <em>Security</em>, <em>System</em>)
      and level (<em>Warn</em> / <em>Error</em>) to pinpoint failing endpoints and JSON metadata payloads.
    </p>
    <table>
      <thead>
        <tr><th style="width:24%;">Symptom</th><th style="width:28%;">Root Cause</th><th>Resolution Step</th></tr>
      </thead>
      <tbody>
        <tr>
          <td><span class="pill pill-warn">42501</span> permission denied for table</td>
          <td>Missing explicit table/sequence grants for <code>service_role</code> after schema creation.</td>
          <td>Apply migrations <code>20261219143000</code> and <code>20261220013000</code>, run <code>NOTIFY pgrst, 'reload schema'</code>, verify with <code>npm run db:health</code>.</td>
        </tr>
        <tr>
          <td>Banner: <em>system log stream not yet active</em></td>
          <td><code>public.system_logs</code> table does not exist yet on live DB.</td>
          <td>Push latest migrations via GitHub Actions or run <code>20261220013000_create_system_logs.sql</code>. Banner disappears automatically.</td>
        </tr>
        <tr>
          <td>Payment shows <em>temporarily unavailable</em></td>
          <td>SSLCommerz Worker secrets missing or gateway disabled in CMS.</td>
          <td>Check <strong>System Logs → Orders &amp; Payments</strong>; confirm <code>SSLCZ_STORE_ID</code>/<code>PASSWD</code> secrets and Payment Config toggles.</td>
        </tr>
        <tr>
          <td>Turnstile bot check fails or doesn't render</td>
          <td>Missing <code>VITE_TURNSTILE_SITE_KEY</code> at build time or mismatched secret.</td>
          <td>Set <code>VITE_TURNSTILE_SITE_KEY</code> (or <code>TURNSTILE_SITE_KEY</code>) in CF Build Vars, <code>TURNSTILE_SECRET_KEY</code> in Runtime Secrets, rebuild.</td>
        </tr>
        <tr>
          <td>Admin login denied / blank tabs</td>
          <td>Missing row in <code>public.admins</code>, duplicate email, or unverified Auth email.</td>
          <td>Verify user UID matches <code>public.admins.uid</code>. Remember: non-super-admins only see 6 operational tabs.</td>
        </tr>
        <tr>
          <td>AI Agent A or B cannot respond</td>
          <td><code>GEMINI_API_KEY</code> missing from Worker secrets or DB unreadable.</td>
          <td>Set <code>GEMINI_API_KEY</code> as Worker Runtime Secret and check <strong>System Logs</strong> for upstream 403/503 errors.</td>
        </tr>
        <tr>
          <td>Env vars vanish after Git deploy</td>
          <td>Missing <code>keep_vars: true</code> in Cloudflare config.</td>
          <td>Confirm <code>"keep_vars": true</code> at top level of <code>wrangler.jsonc</code> and redeploy.</td>
        </tr>
      </tbody>
    </table>
  </div>

  <div class="section">
    <h2><span class="sec-num">10</span> Pre-Release &amp; Maintenance Checklist</h2>
    <div class="two-col">
      <div class="card">
        <h3 style="margin-top:0;">Before Every Production Push</h3>
        <ul class="tight">
          <li>Run <code>npm test</code> — confirm <strong>${stats.testCount}/${stats.testCount}</strong> tests pass.</li>
          <li>Run <code>npm run lint</code> (<code>tsc --noEmit</code>) with zero errors.</li>
          <li>Run <code>npm run build</code> and confirm <code>dist/</code> compiles cleanly.</li>
          <li>Verify new SQL migrations have RLS, indexes, grants &amp; schema reload.</li>
          <li>Keep all secrets exclusively in Worker Runtime Secrets / GitHub Secrets.</li>
        </ul>
      </div>
      <div class="card">
        <h3 style="margin-top:0;">Weekly Super Admin Operations</h3>
        <ul class="tight">
          <li>Inspect <strong>System Logs &amp; Traffic</strong> filtered to <em>Warn / Error</em>.</li>
          <li>Export monthly backup CSVs from <strong>Clients &amp; History</strong> and <strong>Orders</strong>.</li>
          <li>Verify open tickets &amp; failed email/payment entries in <strong>Orders &amp; Inbox</strong>.</li>
          <li>Review active staff accounts under <strong>Admin Roles &amp; RBAC</strong>.</li>
          <li>Re-run <code>node scripts/generate-system-manual-pdf.mjs</code> after major updates.</li>
        </ul>
      </div>
    </div>
    <div class="mini-footer">
      <span>DP Fashion · System Architecture &amp; Operations Manual (v2)</span>
      <span>Auto-generated from live repository metadata (${generatedDate})</span>
    </div>
  </div>

</body>
</html>`;
}

async function main() {
  const stats = collectLiveStats();
  fs.mkdirSync(OUTPUT_DIR, { recursive: true });
  const executablePath = detectChromiumExecutable();
  const browser = await chromium.launch({
    headless: true,
    ...(executablePath ? { executablePath } : {}),
    args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage'],
  });
  try {
    const page = await browser.newPage();
    await page.setContent(buildHtml(stats), { waitUntil: 'load' });
    await page.pdf({
      path: OUTPUT_PDF,
      format: 'A4',
      printBackground: true,
      preferCSSPageSize: true,
    });
    const stat = fs.statSync(OUTPUT_PDF);
    console.log(
      JSON.stringify({
        ok: true,
        output: path.relative(ROOT, OUTPUT_PDF),
        bytes: stat.size,
        stats: {
          tables: stats.tableCount,
          cmsTabs: stats.cmsTabsCount,
          migrations: stats.migrationCount,
          tests: stats.testCount,
        },
      })
    );
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error('Failed to generate DP Fashion System Manual PDF:', err);
  process.exit(1);
});
