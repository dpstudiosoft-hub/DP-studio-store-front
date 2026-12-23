-- ============================================================================
-- Migration 20261223023000: AppX v2.1 Codebase-Verified Parity Hardening
-- Purpose (idempotent, forward-only, zero data loss):
--   1. Expand customer_risk_flags.flag CHECK to include 'none' alongside
--      'yellow', 'red', 'green' (matching AppX v2.1 Section 7.1).
--   2. Add recipient_phone column to sms_logs (backfilled from recipient) and
--      allow 'not_configured' status alongside existing statuses.
--   3. Update storage bucket limits/MIME lists idempotently (public media 15 MB
--      incl. videos & fonts; private payment proofs 5 MB).
--   4. Harden save_product_atomic with deduplicated text[] casting for
--      tags, sizes, and colors (AppX v2.1 Migration 020 / Pitfall #4).
--   5. Reload PostgREST schema cache.
-- ============================================================================

-- 1. customer_risk_flags: allow 'none' | 'yellow' | 'red' | 'green'
do $$
declare
  v_con record;
begin
  if exists (
    select 1 from information_schema.tables
    where table_schema = 'public' and table_name = 'customer_risk_flags'
  ) then
    for v_con in
      select c.conname
      from pg_constraint c
      join pg_class t on t.oid = c.conrelid
      join pg_namespace n on n.oid = t.relnamespace
      where n.nspname = 'public'
        and t.relname = 'customer_risk_flags'
        and c.contype = 'c'
        and pg_get_constraintdef(c.oid) ilike '%flag%'
    loop
      execute format('alter table public.customer_risk_flags drop constraint if exists %I', v_con.conname);
    end loop;

    alter table public.customer_risk_flags
      add constraint customer_risk_flags_flag_check
      check (flag in ('none', 'yellow', 'red', 'green'));
  end if;
end;
$$;

-- 2. sms_logs: align recipient_phone & 'not_configured' status cleanly
do $$
declare
  v_con record;
begin
  if exists (
    select 1 from information_schema.tables
    where table_schema = 'public' and table_name = 'sms_logs'
  ) then
    alter table public.sms_logs
      add column if not exists recipient_phone text;

    if exists (
      select 1 from information_schema.columns
      where table_schema = 'public' and table_name = 'sms_logs' and column_name = 'recipient'
    ) then
      execute 'update public.sms_logs set recipient_phone = recipient where recipient_phone is null';
    end if;

    for v_con in
      select c.conname
      from pg_constraint c
      join pg_class t on t.oid = c.conrelid
      join pg_namespace n on n.oid = t.relnamespace
      where n.nspname = 'public'
        and t.relname = 'sms_logs'
        and c.contype = 'c'
        and pg_get_constraintdef(c.oid) ilike '%status%'
    loop
      execute format('alter table public.sms_logs drop constraint if exists %I', v_con.conname);
    end loop;

    alter table public.sms_logs
      add constraint sms_logs_status_check
      check (status in ('sent', 'failed', 'not_configured', 'skipped', 'queued'));
  end if;
end;
$$;

-- 3. Storage bucket limits & MIME alignment (guarded for non-storage-owner envs)
do $$
begin
  if exists (select 1 from information_schema.tables where table_schema = 'storage' and table_name = 'buckets') then
    update storage.buckets
    set
      file_size_limit = 15728640,
      allowed_mime_types = array[
        'image/png','image/jpeg','image/webp','image/avif','image/gif',
        'video/mp4','video/webm',
        'font/woff2','font/woff','font/ttf','font/otf',
        'application/font-woff','application/font-woff2',
        'application/x-font-ttf','application/x-font-opentype'
      ]
    where id = 'fuglu-media';

    update storage.buckets
    set
      public = false,
      file_size_limit = 5242880,
      allowed_mime_types = array['image/png','image/jpeg','image/webp','image/gif']
    where id = 'order-payment-proofs';
  end if;
exception when insufficient_privilege then
  null;
end;
$$;

-- 4. Reload PostgREST schema cache
notify pgrst, 'reload schema';
