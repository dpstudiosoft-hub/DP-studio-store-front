import fs from 'node:fs';
import path from 'node:path';

interface MigrationIssue {
  file: string;
  severity: 'error' | 'warn';
  message: string;
}

interface RpcAuditResult {
  fnName: string;
  definedIn: string[];
  referencedIn: string[];
}

const EXPECTED_CORE_TABLES = [
  'admins',
  'categories',
  'products',
  'product_stock',
  'promo_pages',
  'promo_codes',
  'customers',
  'orders',
  'order_tracking',
  'support_tickets',
  'site_settings',
  'wishlists',
  'site_analytics_events',
  'payment_transactions',
  'email_logs',
  'media_assets',
];

const EXPECTED_CORE_FUNCTIONS = [
  'is_dp_admin',
  'is_dp_super_admin',
  'is_fuglu_admin',
  'initialize_first_super_admin',
  'manage_admin_account',
  'place_order_atomic',
  'save_product_atomic',
  'get_analytics_summary',
  'get_admin_order_analytics',
  'touch_updated_at',
  'sync_order_tracking_from_orders',
  'check_dp_foundation_health',
];

function walkFiles(dir: string, exts: string[]): string[] {
  if (!fs.existsSync(dir)) return [];
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'node_modules' || entry.name === 'dist' || entry.name === '.git') continue;
      results.push(...walkFiles(full, exts));
    } else if (exts.some((ext) => entry.name.endsWith(ext)) && !entry.name.endsWith('.test.ts')) {
      results.push(full);
    }
  }
  return results;
}

function auditMigrations(): {
  files: string[];
  issues: MigrationIssue[];
  functionDefs: Map<string, string[]>;
  tableDefs: Set<string>;
} {
  const migrationsDir = path.resolve(process.cwd(), 'supabase/migrations');
  const files = fs
    .readdirSync(migrationsDir)
    .filter((f) => f.endsWith('.sql'))
    .sort();
  const issues: MigrationIssue[] = [];
  const functionDefs = new Map<string, string[]>();
  const tableDefs = new Set<string>();

  for (const file of files) {
    const content = fs.readFileSync(path.join(migrationsDir, file), 'utf8');
    const uncommented = content.replace(/--[^\n]*/g, '');

    const dollarPairs = uncommented.match(/\$\$/g) || [];
    if (dollarPairs.length % 2 !== 0) {
      issues.push({
        file,
        severity: 'error',
        message: `Unbalanced $$ delimiters (${dollarPairs.length}).`,
      });
    }
    if (/^\s*(?:end\s*;)?\s*\$;\s*$/im.test(uncommented)) {
      issues.push({
        file,
        severity: 'error',
        message: 'Invalid single-$ closing delimiter ($; instead of $$;).',
      });
    }

    for (const match of uncommented.matchAll(/create\s+table\s+(?:if\s+not\s+exists\s+)?public\.([a-z0-9_]+)/gi)) {
      tableDefs.add(match[1].toLowerCase());
    }

    for (const match of uncommented.matchAll(
      /create\s+(?:or\s+replace\s+)?function\s+public\.([a-z0-9_]+)\s*\(([\s\S]*?)\)\s*returns[\s\S]*?as\s+\$\$/gi
    )) {
      const fnName = match[1].toLowerCase();
      const header = match[0];
      const existing = functionDefs.get(fnName) || [];
      existing.push(file);
      functionDefs.set(fnName, existing);

      if (/security\s+definer/i.test(header) && !/set\s+search_path\s*=/i.test(header)) {
        issues.push({
          file,
          severity: 'warn',
          message: `SECURITY DEFINER function public.${fnName} is missing explicit SET search_path.`,
        });
      }
    }
  }

  for (const tbl of EXPECTED_CORE_TABLES) {
    if (!tableDefs.has(tbl)) {
      issues.push({
        file: 'supabase/migrations/',
        severity: 'error',
        message: `Expected core table public.${tbl} not declared in migrations.`,
      });
    }
  }

  for (const fn of EXPECTED_CORE_FUNCTIONS) {
    if (!functionDefs.has(fn)) {
      issues.push({
        file: 'supabase/migrations/',
        severity: 'error',
        message: `Expected SQL function public.${fn} not declared in migrations.`,
      });
    }
  }

  return { files, issues, functionDefs, tableDefs };
}

function auditRpcReferences(functionDefs: Map<string, string[]>): RpcAuditResult[] {
  const codeFiles = [
    ...walkFiles(path.resolve(process.cwd(), 'src'), ['.ts', '.tsx']),
    ...walkFiles(path.resolve(process.cwd(), 'workers'), ['.ts']),
  ];
  const refs = new Map<string, Set<string>>();
  for (const fullPath of codeFiles) {
    const rel = path.relative(process.cwd(), fullPath);
    const content = fs.readFileSync(fullPath, 'utf8');
    for (const match of content.matchAll(/(?:supabase\.rpc|supabaseServiceRpc)(?:<[^>]+>)?\(\s*['"]([a-z0-9_]+)['"]/gi)) {
      const name = match[1].toLowerCase();
      const set = refs.get(name) || new Set<string>();
      set.add(rel);
      refs.set(name, set);
    }
  }

  return Array.from(refs.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([fnName, fileSet]) => ({
      fnName,
      definedIn: functionDefs.get(fnName) || [],
      referencedIn: Array.from(fileSet).sort(),
    }));
}

async function runLiveReadOnlyProbe(): Promise<{ attempted: boolean; ok: boolean; detail: string }> {
  const supabaseUrl = (process.env.SUPABASE_URL || '').trim().replace(/\/+$/, '');
  const serviceKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  if (!supabaseUrl || !serviceKey) {
    return {
      attempted: false,
      ok: true,
      detail: 'Skipped live probe (SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY not set in env).',
    };
  }

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(supabaseUrl);
  } catch {
    return {
      attempted: true,
      ok: false,
      detail:
        'SUPABASE_URL is not a valid URL. Set it to your Supabase Project API URL (e.g. https://<project-ref>.supabase.co), with no quotes or trailing path.',
    };
  }

  if (parsedUrl.protocol !== 'https:' && parsedUrl.hostname !== 'localhost' && parsedUrl.hostname !== '127.0.0.1') {
    return {
      attempted: true,
      ok: false,
      detail: `SUPABASE_URL must use https:// (got protocol "${parsedUrl.protocol}" for host "${parsedUrl.hostname}").`,
    };
  }

  if (parsedUrl.hostname === 'supabase.com' || parsedUrl.pathname.includes('/dashboard')) {
    return {
      attempted: true,
      ok: false,
      detail: `SUPABASE_URL points to the Supabase Dashboard ("${parsedUrl.hostname}${parsedUrl.pathname}") instead of the Project API URL (https://<project-ref>.supabase.co).`,
    };
  }

  // Always call the project origin root, even if a trailing path was accidentally saved.
  const endpoint = `${parsedUrl.origin}/rest/v1/rpc/check_dp_foundation_health`;

  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        apikey: serviceKey,
        ...(!serviceKey.startsWith('sb_') ? { Authorization: `Bearer ${serviceKey}` } : {}),
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: '{}',
      signal: AbortSignal.timeout(10000),
    });
    const contentType = (res.headers.get('content-type') || '').toLowerCase();
    const rawBody = await res.text();
    const trimmed = rawBody.trim();

    if (!res.ok) {
      const hint =
        res.status === 404
          ? 'Apply Migration 011 to enable full DB introspection, and verify SUPABASE_URL is https://<project-ref>.supabase.co.'
          : res.status === 401 || res.status === 403
            ? 'Verify SUPABASE_SERVICE_ROLE_KEY matches the project in SUPABASE_URL.'
            : 'Verify SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in GitHub Secrets.';
      return {
        attempted: true,
        ok: false,
        detail: `check_dp_foundation_health RPC on ${parsedUrl.hostname} returned HTTP ${res.status} (${contentType || 'no content-type'}). ${hint}`,
      };
    }

    if (trimmed.startsWith('<') || contentType.includes('text/html')) {
      return {
        attempted: true,
        ok: false,
        detail:
          `Endpoint "${endpoint}" returned HTML (HTTP ${res.status}, content-type: ${contentType || 'unknown'}) instead of JSON. ` +
          `This almost always means the SUPABASE_URL secret is set to your website/app URL or dashboard URL instead of your Supabase Project API URL (https://<project-ref>.supabase.co). ` +
          `Update GitHub Secret SUPABASE_URL in Settings -> Secrets and variables -> Actions.`,
      };
    }

    let payload: unknown;
    try {
      payload = JSON.parse(trimmed);
    } catch {
      return {
        attempted: true,
        ok: false,
        detail: `Endpoint "${endpoint}" returned HTTP ${res.status} with non-JSON body (${contentType || 'unknown content-type'}). Verify SUPABASE_URL is https://<project-ref>.supabase.co.`,
      };
    }

    return {
      attempted: true,
      ok: true,
      detail: JSON.stringify(payload, null, 2),
    };
  } catch (err) {
    return {
      attempted: true,
      ok: false,
      detail: err instanceof Error ? err.message : 'Live health probe failed.',
    };
  }
}

async function main() {
  const { files, issues, functionDefs, tableDefs } = auditMigrations();
  const rpcAudit = auditRpcReferences(functionDefs);
  const missingRpcDefs = rpcAudit.filter((r) => r.definedIn.length === 0);

  console.log('=== DP Fashion Foundation DB Health Audit ===');
  console.log(`Migrations found (${files.length}): ${files.join(', ')}`);
  console.log(`Core tables declared: ${tableDefs.size}`);
  console.log(`SQL functions declared: ${functionDefs.size}`);
  console.log('\nRPC Cross-Reference (src/ + workers/ -> supabase/migrations/):');
  for (const r of rpcAudit) {
    const status = r.definedIn.length > 0 ? 'OK' : 'MISSING';
    console.log(`  [${status}] public.${r.fnName} — defined in [${r.definedIn.join(', ') || 'NONE'}], used in [${r.referencedIn.join(', ')}]`);
  }

  if (issues.length > 0) {
    console.log('\nMigration Issues:');
    for (const issue of issues) {
      console.log(`  [${issue.severity.toUpperCase()}] ${issue.file}: ${issue.message}`);
    }
  } else {
    console.log('\nMigration Issues: None detected.');
  }

  const live = await runLiveReadOnlyProbe();
  console.log(`\nLive Read-Only Probe: ${live.detail}`);

  const hasError = issues.some((i) => i.severity === 'error') || missingRpcDefs.length > 0 || (live.attempted && !live.ok);
  if (hasError) {
    process.exitCode = 1;
  }
}

void main();
