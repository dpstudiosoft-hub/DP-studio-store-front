import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const MIGRATIONS_DIR = path.resolve(process.cwd(), 'supabase/migrations');
const SAFE_FILENAME_RE = /^[a-zA-Z0-9._-]+\.sql$/;
const SAFE_CHECKSUM_RE = /^[a-f0-9]{64}$/;

interface MigrationFile {
  filename: string;
  fullPath: string;
  sql: string;
  checksum: string;
}

interface ParsedArgs {
  dryRun: boolean;
  baselineThrough: string | null;
}

interface DbConnectionConfig {
  host: string;
  port: string;
  database: string;
  user: string;
  password: string | null;
}

function parseArgs(argv: string[]): ParsedArgs {
  let dryRun = false;
  let baselineThrough: string | null = null;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--dry-run') {
      dryRun = true;
    } else if (arg === '--baseline') {
      const target = (argv[i + 1] || '').trim();
      if (!target) {
        throw new Error('Missing filename argument after --baseline (e.g. --baseline 008_production_readiness.sql).');
      }
      if (!SAFE_FILENAME_RE.test(target)) {
        throw new Error(`Invalid baseline filename: ${target}`);
      }
      baselineThrough = target;
      i += 1;
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }

  return { dryRun, baselineThrough };
}

function loadMigrations(): MigrationFile[] {
  if (!fs.existsSync(MIGRATIONS_DIR)) {
    throw new Error(`Migrations directory not found: ${MIGRATIONS_DIR}`);
  }
  const names = fs
    .readdirSync(MIGRATIONS_DIR)
    .filter((name) => name.endsWith('.sql'))
    .sort((a, b) => a.localeCompare(b));

  return names.map((filename) => {
    if (!SAFE_FILENAME_RE.test(filename)) {
      throw new Error(`Unsafe migration filename rejected: ${filename}`);
    }
    const fullPath = path.join(MIGRATIONS_DIR, filename);
    const sql = fs.readFileSync(fullPath, 'utf8');
    const checksum = crypto.createHash('sha256').update(sql, 'utf8').digest('hex');
    return { filename, fullPath, sql, checksum };
  });
}

function assertValidDbUrl(raw: string): DbConnectionConfig {
  const dbUrl = raw.trim();
  if (!dbUrl) {
    throw new Error(
      'SUPABASE_DB_URL is not set. Add your Supabase Session/Direct Postgres connection string as the SUPABASE_DB_URL secret.'
    );
  }
  let parsed: URL;
  try {
    parsed = new URL(dbUrl);
  } catch {
    throw new Error('SUPABASE_DB_URL is not a valid connection URL.');
  }
  if (parsed.protocol !== 'postgres:' && parsed.protocol !== 'postgresql:') {
    throw new Error('SUPABASE_DB_URL must use postgres:// or postgresql:// protocol.');
  }
  if (!parsed.hostname) {
    throw new Error('SUPABASE_DB_URL is missing a database host.');
  }
  if (!parsed.username) {
    throw new Error('SUPABASE_DB_URL is missing a database user.');
  }

  const database = decodeURIComponent(parsed.pathname.replace(/^\/+/, '') || 'postgres');
  let password: string | null = null;
  if (parsed.password) {
    try {
      password = decodeURIComponent(parsed.password);
    } catch {
      throw new Error('SUPABASE_DB_URL contains an invalid percent-encoded password.');
    }
  }

  return {
    host: parsed.hostname,
    port: parsed.port || '5432',
    database,
    user: decodeURIComponent(parsed.username),
    password,
  };
}

function runPsql(dbConfig: DbConnectionConfig, sql: string, extraArgs: string[] = []): string {
  return execFileSync(
    'psql',
    [
      '-X',
      '-v',
      'ON_ERROR_STOP=1',
      '--host',
      dbConfig.host,
      '--port',
      dbConfig.port,
      '--dbname',
      dbConfig.database,
      '--username',
      dbConfig.user,
      ...extraArgs,
    ],
    {
      input: sql,
      encoding: 'utf8',
      stdio: ['pipe', 'pipe', 'pipe'],
      env: {
        ...process.env,
        PGCONNECT_TIMEOUT: '15',
        PGSSLMODE: 'require',
        PGPASSWORD: dbConfig.password || undefined,
      },
    }
  );
}

function ensureTrackingTable(dbConfig: DbConnectionConfig): void {
  const ddl = `
create table if not exists public.app_schema_migrations (
  filename text primary key,
  checksum text not null,
  applied_at timestamptz not null default now()
);
alter table public.app_schema_migrations enable row level security;
revoke all on table public.app_schema_migrations from public, anon, authenticated;
grant select, insert, update, delete on table public.app_schema_migrations to service_role;
`;
  runPsql(dbConfig, ddl, ['--quiet']);
}

function fetchAppliedMigrations(dbConfig: DbConnectionConfig): Map<string, string> {
  const output = runPsql(
    dbConfig,
    'select filename, checksum from public.app_schema_migrations order by filename asc;',
    ['-t', '-A', '-F', '|', '--quiet']
  );
  const applied = new Map<string, string>();
  for (const line of output.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const sep = trimmed.indexOf('|');
    if (sep === -1) continue;
    const filename = trimmed.slice(0, sep).trim();
    const checksum = trimmed.slice(sep + 1).trim();
    if (filename) applied.set(filename, checksum);
  }
  return applied;
}

function recordMigration(dbConfig: DbConnectionConfig, migration: MigrationFile): void {
  if (!SAFE_FILENAME_RE.test(migration.filename) || !SAFE_CHECKSUM_RE.test(migration.checksum)) {
    throw new Error(`Refusing to record invalid migration metadata: ${migration.filename}`);
  }
  const sql = `
insert into public.app_schema_migrations (filename, checksum, applied_at)
values ('${migration.filename}', '${migration.checksum}', now())
on conflict (filename) do nothing;
`;
  runPsql(dbConfig, sql, ['--quiet']);
}

function applyMigrationAtomically(dbConfig: DbConnectionConfig, migration: MigrationFile): void {
  if (!SAFE_FILENAME_RE.test(migration.filename) || !SAFE_CHECKSUM_RE.test(migration.checksum)) {
    throw new Error(`Refusing to apply invalid migration metadata: ${migration.filename}`);
  }
  const wrappedSql = `${migration.sql}
;
insert into public.app_schema_migrations (filename, checksum, applied_at)
values ('${migration.filename}', '${migration.checksum}', now())
on conflict (filename) do nothing;
`;
  runPsql(dbConfig, wrappedSql, ['--single-transaction', '--quiet']);
}

function main() {
  const { dryRun, baselineThrough } = parseArgs(process.argv.slice(2));
  const migrations = loadMigrations();

  if (baselineThrough && !migrations.some((m) => m.filename === baselineThrough)) {
    throw new Error(`Baseline target "${baselineThrough}" does not exist in supabase/migrations/.`);
  }

  console.log(`Found ${migrations.length} migration file(s) in supabase/migrations/.`);

  const rawDbUrl = process.env.SUPABASE_DB_URL || '';
  if (dryRun && !rawDbUrl.trim()) {
    console.log('Dry run (offline — SUPABASE_DB_URL not set): listing migration order:');
    for (const m of migrations) {
      console.log(`  [PENDING*] ${m.filename} (sha256: ${m.checksum.slice(0, 12)})`);
    }
    return;
  }

  const dbConfig = assertValidDbUrl(rawDbUrl);
  ensureTrackingTable(dbConfig);
  const applied = fetchAppliedMigrations(dbConfig);

  if (baselineThrough) {
    const targets = migrations.filter((m) => m.filename.localeCompare(baselineThrough) <= 0);
    let recorded = 0;
    for (const m of targets) {
      if (applied.has(m.filename)) {
        console.log(`  [ALREADY RECORDED] ${m.filename}`);
        continue;
      }
      if (dryRun) {
        console.log(`  [WOULD BASELINE] ${m.filename}`);
      } else {
        recordMigration(dbConfig, m);
        console.log(`  [BASELINED] ${m.filename}`);
      }
      recorded += 1;
    }
    console.log(dryRun ? `Dry run complete (${recorded} would be baselined).` : `Baseline complete (${recorded} recorded).`);
    return;
  }

  const pending: MigrationFile[] = [];
  for (const m of migrations) {
    const recordedChecksum = applied.get(m.filename);
    if (recordedChecksum) {
      if (recordedChecksum !== m.checksum) {
        console.warn(
          `  [WARN] ${m.filename} checksum changed since it was applied (db=${recordedChecksum.slice(0, 12)}, local=${m.checksum.slice(0, 12)}). Skipping already-applied file.`
        );
      } else {
        console.log(`  [APPLIED] ${m.filename}`);
      }
      continue;
    }
    pending.push(m);
  }

  if (pending.length === 0) {
    console.log('Database is already up to date. Zero pending migrations.');
    return;
  }

  console.log(`\nPending migrations (${pending.length}):`);
  for (const m of pending) {
    if (dryRun) {
      console.log(`  [WOULD APPLY] ${m.filename} (sha256: ${m.checksum.slice(0, 12)})`);
    } else {
      console.log(`  [APPLYING] ${m.filename} ...`);
      applyMigrationAtomically(dbConfig, m);
      console.log(`  [DONE] ${m.filename}`);
    }
  }

  console.log(
    dryRun
      ? `\nDry run complete (${pending.length} pending).`
      : `\nSuccessfully applied ${pending.length} migration(s).`
  );
}

main();
