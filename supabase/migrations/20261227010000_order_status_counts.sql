-- ============================================================================
-- Migration 20261227010000 (Migration 021): Order Status Counts & Index
-- Purpose (idempotent, forward-only, zero data loss):
--   1. Create composite index public.idx_orders_status_created_at on
--      public.orders (status, created_at desc) for fast queue & tab counting.
--   2. Add service_role-only public.get_order_status_counts() RPC executing
--      a single GROUP BY status scan over public.orders.
--   3. Reload PostgREST schema cache.
-- ============================================================================

-- 1. Composite queue/status index on public.orders
create index if not exists idx_orders_status_created_at
  on public.orders (status, created_at desc);

-- 2. Single GROUP BY status counter RPC (service_role-only)
create or replace function public.get_order_status_counts()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_counts jsonb;
  v_total bigint := 0;
begin
  select
    coalesce(
      jsonb_object_agg(s.status, s.cnt),
      '{}'::jsonb
    ),
    coalesce(sum(s.cnt), 0)
  into v_counts, v_total
  from (
    select status, count(*)::bigint as cnt
    from public.orders
    group by status
  ) s;

  return jsonb_build_object(
    'pending', coalesce((v_counts ->> 'pending')::bigint, 0),
    'confirmed', coalesce((v_counts ->> 'confirmed')::bigint, 0),
    'shipped', coalesce((v_counts ->> 'shipped')::bigint, 0),
    'delivered', coalesce((v_counts ->> 'delivered')::bigint, 0),
    'settled', coalesce((v_counts ->> 'settled')::bigint, 0),
    'returned_to_sender', coalesce((v_counts ->> 'returned_to_sender')::bigint, 0),
    'cancelled', coalesce((v_counts ->> 'cancelled')::bigint, 0),
    'total', v_total
  );
end;
$$;

revoke all on function public.get_order_status_counts() from public, anon, authenticated;
grant execute on function public.get_order_status_counts() to service_role;

-- 3. Reload PostgREST schema cache
notify pgrst, 'reload schema';
