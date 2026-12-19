-- ============================================================================
-- Migration 011: Foundation Recovery & Security Hardening (Forward-Only, Safe)
-- Purpose:
--   1. Reconcile mutable search_path on public.touch_updated_at() (DEF-02 align)
--   2. Re-assert admin/super_admin helper functions + DEF-03 is_fuglu_admin()
--   3. Provide read-only public.check_dp_foundation_health() RPC (service_role)
--   4. Re-assert public.admins RLS guardrails without deleting any rows
--
-- SAFETY GUARANTEES:
--   - ZERO DROP TABLE, DROP COLUMN, DROP FUNCTION, DELETE, or TRUNCATE
--   - Preserves existing 1-arg initialize_first_super_admin(uuid) on live DB
--   - Preserves all DEF-03 fuglu aliases (is_fuglu_admin, fuglu-media)
--   - Does NOT modify any customer, order, product, or admin row data
-- ============================================================================

-- 1. Harden touch_updated_at() with explicit search_path (non-destructive)
create or replace function public.touch_updated_at()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- 2. Re-assert authoritative RBAC helper functions (public.admins source of truth)
create or replace function public.is_dp_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select
    auth.uid() is not null
    and exists (
      select 1 from public.admins a
      where a.uid = auth.uid()
        and a.role in ('super_admin', 'admin')
    );
$$;

create or replace function public.is_dp_super_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select
    auth.uid() is not null
    and exists (
      select 1 from public.admins a
      where a.uid = auth.uid()
        and a.role = 'super_admin'
    );
$$;

-- Permanent backward-compatible alias (DEF-03)
create or replace function public.is_fuglu_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.is_dp_admin();
$$;

revoke all on function public.is_dp_admin() from public;
revoke all on function public.is_dp_super_admin() from public;
revoke all on function public.is_fuglu_admin() from public;
grant execute on function public.is_dp_admin() to authenticated, service_role;
grant execute on function public.is_dp_super_admin() to authenticated, service_role;
grant execute on function public.is_fuglu_admin() to authenticated, service_role;

-- 3. Re-assert public.admins RLS & ensure existing super_admin/admin rows remain untouched
alter table public.admins enable row level security;

do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public'
      and tablename = 'admins'
      and policyname = 'admins_select'
  ) then
    create policy "admins_select" on public.admins
      for select
      using (auth.uid() = uid or public.is_dp_admin());
  end if;

  if not exists (
    select 1 from pg_policies
    where schemaname = 'public'
      and tablename = 'admins'
      and policyname = 'admins_insert_block'
  ) then
    create policy "admins_insert_block" on public.admins
      for insert
      with check (false);
  end if;

  if not exists (
    select 1 from pg_policies
    where schemaname = 'public'
      and tablename = 'admins'
      and policyname = 'admins_update_block'
  ) then
    create policy "admins_update_block" on public.admins
      for update
      using (false) with check (false);
  end if;

  if not exists (
    select 1 from pg_policies
    where schemaname = 'public'
      and tablename = 'admins'
      and policyname = 'admins_delete_block'
  ) then
    create policy "admins_delete_block" on public.admins
      for delete
      using (false);
  end if;
end;
$$;

-- 4. Read-only Foundation Health & Function Drift Check RPC (service_role only)
create or replace function public.check_dp_foundation_health()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_catalog
as $$
declare
  v_tables jsonb;
  v_functions jsonb;
  v_order_cols jsonb;
  v_admin_counts jsonb;
  v_buckets jsonb := '[]'::jsonb;
  v_init_sigs jsonb;
begin
  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'table', t.tbl,
        'exists', (c.oid is not null),
        'rlsEnabled', coalesce(c.relrowsecurity, false)
      )
      order by t.tbl
    ),
    '[]'::jsonb
  )
  into v_tables
  from unnest(array[
    'admins',
    'categories',
    'customers',
    'email_logs',
    'media_assets',
    'order_tracking',
    'orders',
    'payment_transactions',
    'product_stock',
    'products',
    'promo_codes',
    'promo_pages',
    'site_analytics_events',
    'site_settings',
    'support_tickets',
    'wishlists'
  ]) as t(tbl)
  left join pg_namespace n on n.nspname = 'public'
  left join pg_class c on c.relnamespace = n.oid and c.relname = t.tbl and c.relkind = 'r';

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'name', p.proname,
        'args', pg_get_function_identity_arguments(p.oid),
        'securityDefiner', p.prosecdef,
        'searchPathPinned', exists (
          select 1 from unnest(coalesce(p.proconfig, '{}'::text[])) cfg
          where cfg like 'search_path=%'
        )
      )
      order by p.proname, pg_get_function_identity_arguments(p.oid)
    ),
    '[]'::jsonb
  )
  into v_functions
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public'
    and p.proname in (
      'check_dp_foundation_health',
      'get_admin_order_analytics',
      'get_analytics_summary',
      'initialize_first_super_admin',
      'is_dp_admin',
      'is_dp_super_admin',
      'is_fuglu_admin',
      'manage_admin_account',
      'place_order_atomic',
      'save_product_atomic',
      'sync_order_tracking_from_orders',
      'touch_updated_at'
    );

  select coalesce(
    jsonb_agg(pg_get_function_identity_arguments(p.oid) order by pg_get_function_identity_arguments(p.oid)),
    '[]'::jsonb
  )
  into v_init_sigs
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public'
    and p.proname = 'initialize_first_super_admin';

  select coalesce(
    jsonb_agg(col.col_name order by col.col_name),
    '[]'::jsonb
  )
  into v_order_cols
  from unnest(array[
    'payment_proof_path',
    'payment_verified_by',
    'payment_verified_at',
    'payment_rejection_reason'
  ]) as col(col_name)
  where exists (
    select 1
    from information_schema.columns ic
    where ic.table_schema = 'public'
      and ic.table_name = 'orders'
      and ic.column_name = col.col_name
  );

  select jsonb_build_object(
    'superAdmin', coalesce(count(*) filter (where role = 'super_admin'), 0),
    'admin', coalesce(count(*) filter (where role = 'admin'), 0),
    'total', coalesce(count(*), 0)
  )
  into v_admin_counts
  from public.admins;

  if exists (
    select 1 from information_schema.tables
    where table_schema = 'storage' and table_name = 'buckets'
  ) then
    select coalesce(
      jsonb_agg(
        jsonb_build_object(
          'id', b.id,
          'public', b.public,
          'fileSizeLimit', b.file_size_limit
        )
        order by b.id
      ),
      '[]'::jsonb
    )
    into v_buckets
    from storage.buckets b
    where b.id in ('fuglu-media', 'order-payment-proofs');
  end if;

  return jsonb_build_object(
    'ok', true,
    'checkedAt', now(),
    'adminCounts', v_admin_counts,
    'tables', v_tables,
    'functions', v_functions,
    'initializeFirstSuperAdminSignatures', v_init_sigs,
    'migration010OrderColumnsPresent', v_order_cols,
    'storageBuckets', v_buckets
  );
end;
$$;

revoke all on function public.check_dp_foundation_health() from public, anon, authenticated;
grant execute on function public.check_dp_foundation_health() to service_role;
