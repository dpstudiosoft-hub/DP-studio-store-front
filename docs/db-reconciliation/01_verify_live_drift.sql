-- ============================================================================
-- READ-ONLY Verification Queries for Supabase Production Drift Inspection
-- Project: tyeebvrgypbjcuivyezz (DP Fashion)
-- Safe to run in Supabase SQL Editor: performs zero writes or DDL.
-- ============================================================================

-- 1. Check applied migration history (look for 009 and remote 20261215074230_*)
select version, name
from supabase_migrations.schema_migrations
order by version asc;

-- 2. Verify initialize_first_super_admin signature(s) & search_path
select
  n.nspname as schema_name,
  p.proname as function_name,
  pg_get_function_identity_arguments(p.oid) as identity_args,
  p.prosecdef as security_definer,
  p.proconfig as function_config
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public'
  and p.proname in (
    'initialize_first_super_admin',
    'manage_admin_account',
    'place_order_atomic',
    'save_product_atomic',
    'touch_updated_at',
    'sync_order_tracking_from_orders',
    'is_dp_admin',
    'is_dp_super_admin',
    'is_fuglu_admin'
  )
order by p.proname, identity_args;

-- 3. Inspect current touch_updated_at() & trigger definitions (to reconcile 20261215074230 drift)
select pg_get_functiondef(p.oid) as definition
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public'
  and p.proname in ('touch_updated_at', 'sync_order_tracking_from_orders');

-- 4. Verify RLS is enabled on all core tables
select
  c.relname as table_name,
  c.relrowsecurity as rls_enabled,
  c.relforcerowsecurity as force_rls
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public'
  and c.relkind = 'r'
order by c.relname;

-- 5. Check Storage buckets and public visibility flags
select id, name, public, file_size_limit, allowed_mime_types
from storage.buckets
order by id;

-- 6. Verify Migration 010 columns on public.orders (non-destructive read)
select column_name, data_type, is_nullable
from information_schema.columns
where table_schema = 'public'
  and table_name = 'orders'
  and column_name in (
    'payment_proof_path',
    'payment_verified_by',
    'payment_verified_at',
    'payment_rejection_reason'
  )
order by column_name;

-- 7. Check current admin bootstrap state (row count only; no PII exposed)
select role, count(*) as admin_count
from public.admins
group by role;
