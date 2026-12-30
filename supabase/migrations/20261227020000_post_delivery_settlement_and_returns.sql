-- ============================================================================
-- Migration 20261227020000 (Migration 022): Post-Delivery Settlement & Returns
-- Purpose (idempotent, forward-only, zero data loss):
--   1. Add post-delivery lifecycle columns on public.orders:
--      delivered_at, settled_at, returned_at, archived_at, stock_restored_at.
--   2. Expand orders_status_check to 7 canonical statuses:
--      pending, confirmed, shipped, delivered, settled, returned_to_sender,
--      cancelled.
--   3. Add partial indexes: idx_orders_settled_at, idx_orders_returned_at,
--      idx_orders_active_queue.
--   4. Ensure media_assets (folder, alt_text) and payment_transactions
--      (gateway_response_json, refund fields, 9-state status check) columns
--      exist cleanly.
--   5. Add return tracking columns on public.customer_risk_flags
--      (return_count, last_return_at, account_id) and enforce
--      none | green | yellow | red flag constraint.
--   6. Add service_role-only RPCs:
--      - public.record_customer_return_risk(p_customer_key, p_returned_at)
--      - public.get_daily_settlement_summary(p_day)
--   7. Upgrade public.update_order_status_atomic(p_order_id, p_new_status, p_note)
--      for 7-state transitions, pending_cod -> verified settlement promotion,
--      idempotent stock restoration via stock_restored_at IS NULL, and
--      automatic return risk recording on returned_to_sender.
--   8. Upgrade public.get_admin_order_analytics(p_from, p_to) with full
--      7-status breakdown while preserving all existing return keys.
--   9. Reload PostgREST schema cache.
-- ============================================================================

-- 1. Orders post-delivery settlement & return columns (never hard-delete orders)
alter table public.orders
  add column if not exists delivered_at timestamptz,
  add column if not exists settled_at timestamptz,
  add column if not exists returned_at timestamptz,
  add column if not exists archived_at timestamptz,
  add column if not exists stock_restored_at timestamptz;

-- 2. Expand orders_status_check to 7 canonical statuses
do $$
declare
  v_con record;
begin
  for v_con in
    select c.conname
    from pg_constraint c
    join pg_class t on t.oid = c.conrelid
    join pg_namespace n on n.oid = t.relnamespace
    where n.nspname = 'public'
      and t.relname = 'orders'
      and c.contype = 'c'
      and pg_get_constraintdef(c.oid) ilike '%status%'
      and pg_get_constraintdef(c.oid) not ilike '%payment_verification_status%'
  loop
    execute format('alter table public.orders drop constraint if exists %I', v_con.conname);
  end loop;

  alter table public.orders
    add constraint orders_status_check
    check (
      status in (
        'pending',
        'confirmed',
        'shipped',
        'delivered',
        'settled',
        'returned_to_sender',
        'cancelled'
      )
    );
end;
$$;

-- 3. Partial indexes for settlement, return reporting, and active fulfillment queue
create index if not exists idx_orders_settled_at
  on public.orders (settled_at desc)
  where settled_at is not null;

create index if not exists idx_orders_returned_at
  on public.orders (returned_at desc)
  where returned_at is not null;

create index if not exists idx_orders_active_queue
  on public.orders (status, created_at desc)
  where status in ('pending', 'confirmed', 'shipped', 'delivered');

-- 4. Align media_assets metadata columns (folder, alt_text)
alter table public.media_assets
  add column if not exists folder text not null default 'products',
  add column if not exists alt_text text not null default '';

-- 5. Align payment_transactions gateway payload, refund fields & 9-state status check
alter table public.payment_transactions
  add column if not exists gateway_response_json jsonb,
  add column if not exists refund_ref_id text,
  add column if not exists refund_amount_bdt numeric(12, 2),
  add column if not exists refund_status text,
  add column if not exists refund_reason text,
  add column if not exists refunded_at timestamptz,
  add column if not exists refund_response_json jsonb,
  add column if not exists expires_at timestamptz;

do $$
declare
  v_con record;
begin
  for v_con in
    select c.conname
    from pg_constraint c
    join pg_class t on t.oid = c.conrelid
    join pg_namespace n on n.oid = t.relnamespace
    where n.nspname = 'public'
      and t.relname = 'payment_transactions'
      and c.contype = 'c'
      and pg_get_constraintdef(c.oid) ilike '%status%'
      and pg_get_constraintdef(c.oid) not ilike '%refund_status%'
  loop
    execute format('alter table public.payment_transactions drop constraint if exists %I', v_con.conname);
  end loop;

  alter table public.payment_transactions
    add constraint payment_transactions_status_check
    check (
      status in (
        'initiated',
        'validated',
        'failed',
        'cancelled',
        'expired',
        'refund_pending',
        'refunded',
        'amount_mismatch',
        'currency_mismatch'
      )
    );
end;
$$;

-- 6. Customer risk flags return tracking columns & enum safety
alter table public.customer_risk_flags
  add column if not exists return_count integer not null default 0,
  add column if not exists last_return_at timestamptz,
  add column if not exists account_id text;

do $$
declare
  v_con record;
begin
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
end;
$$;

-- 7. service_role-only RPC: record_customer_return_risk
--    Atomically increments return_count and sets last_return_at.
--    Auto-marks 'yellow' at return_count >= 2 ONLY when current flag is not
--    manually locked as 'red' or 'green'.
create or replace function public.record_customer_return_risk(
  p_customer_key text,
  p_returned_at timestamptz default now()
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_key text := lower(trim(coalesce(p_customer_key, '')));
  v_ts timestamptz := coalesce(p_returned_at, now());
  v_row public.customer_risk_flags;
begin
  if v_key = '' then
    return jsonb_build_object(
      'ok', false,
      'skipped', true,
      'reason', 'empty_customer_key'
    );
  end if;

  insert into public.customer_risk_flags (
    customer_key,
    flag,
    return_count,
    last_return_at,
    note,
    updated_at
  ) values (
    v_key,
    'none',
    1,
    v_ts,
    'Auto-tracked courier return',
    now()
  )
  on conflict (customer_key) do update
  set return_count = public.customer_risk_flags.return_count + 1,
      last_return_at = greatest(coalesce(public.customer_risk_flags.last_return_at, v_ts), v_ts),
      flag = case
        when public.customer_risk_flags.flag in ('red', 'green') then public.customer_risk_flags.flag
        when public.customer_risk_flags.return_count + 1 >= 2 then 'yellow'
        else public.customer_risk_flags.flag
      end,
      updated_at = now()
  returning * into v_row;

  return jsonb_build_object(
    'ok', true,
    'customerKey', v_row.customer_key,
    'flag', v_row.flag,
    'returnCount', v_row.return_count,
    'lastReturnAt', v_row.last_return_at
  );
end;
$$;

revoke all on function public.record_customer_return_risk(text, timestamptz) from public, anon, authenticated;
grant execute on function public.record_customer_return_risk(text, timestamptz) to service_role;

-- 8. service_role-only RPC: get_daily_settlement_summary
create or replace function public.get_daily_settlement_summary(
  p_day date default current_date
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_day date := coalesce(p_day, (now() at time zone 'UTC')::date);
  v_start timestamptz := (v_day::timestamp at time zone 'UTC');
  v_end timestamptz := ((v_day + 1)::timestamp at time zone 'UTC');
  v_settled_count bigint := 0;
  v_settled_amount numeric(14, 2) := 0;
  v_returned_count bigint := 0;
  v_delivered_count bigint := 0;
  v_cancelled_count bigint := 0;
begin
  select
    count(*) filter (where settled_at >= v_start and settled_at < v_end),
    coalesce(sum(total_bdt) filter (where settled_at >= v_start and settled_at < v_end), 0),
    count(*) filter (where returned_at >= v_start and returned_at < v_end),
    count(*) filter (where delivered_at >= v_start and delivered_at < v_end),
    count(*) filter (where status = 'cancelled' and updated_at >= v_start and updated_at < v_end)
  into
    v_settled_count,
    v_settled_amount,
    v_returned_count,
    v_delivered_count,
    v_cancelled_count
  from public.orders;

  return jsonb_build_object(
    'day', to_char(v_day, 'YYYY-MM-DD'),
    'settledCount', v_settled_count,
    'settledAmountBDT', v_settled_amount,
    'returnedCount', v_returned_count,
    'returnedTodayCount', v_returned_count,
    'deliveredCount', v_delivered_count,
    'cancelledCount', v_cancelled_count
  );
end;
$$;

revoke all on function public.get_daily_settlement_summary(date) from public, anon, authenticated;
grant execute on function public.get_daily_settlement_summary(date) to service_role;

-- 9. Upgrade public.update_order_status_atomic for 7-state lifecycle
create or replace function public.update_order_status_atomic(
  p_order_id text,
  p_new_status text,
  p_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_order public.orders;
  v_new_status text := lower(trim(coalesce(p_new_status, '')));
  v_now timestamptz := now();
  v_item jsonb;
  v_product_id text;
  v_variant_id text;
  v_qty integer;
  v_stock_id text;
  v_restored_units integer := 0;
  v_should_restore boolean := false;
  v_new_ver_status text;
  v_stock_restored_at timestamptz;
  v_delivered_at timestamptz;
  v_settled_at timestamptz;
  v_returned_at timestamptz;
  v_customer_key text;
begin
  if auth.role() = 'anon' then
    raise exception 'Authentication required.';
  end if;

  if auth.uid() is not null and not public.is_app_admin() then
    raise exception 'Admin privileges required to update order status.';
  end if;

  if v_new_status not in (
    'pending',
    'confirmed',
    'shipped',
    'delivered',
    'settled',
    'returned_to_sender',
    'cancelled'
  ) then
    raise exception 'Invalid order status: %.', coalesce(p_new_status, 'null');
  end if;

  select * into v_order
  from public.orders
  where id = p_order_id or order_number = p_order_id
  for update;

  if not found then
    raise exception 'Order % not found.', p_order_id;
  end if;

  -- Guard terminal / invalid state transitions
  if v_order.status = 'cancelled' and v_new_status <> 'cancelled' then
    raise exception 'Cancelled orders cannot transition back to %.', v_new_status;
  end if;

  if v_order.status = 'returned_to_sender' and v_new_status <> 'returned_to_sender' then
    raise exception 'Returned orders cannot transition back to %.', v_new_status;
  end if;

  if v_order.status = 'settled' and v_new_status <> 'settled' then
    raise exception 'Settled orders cannot transition back to %.', v_new_status;
  end if;

  if v_order.status = 'pending' and v_new_status = 'delivered' then
    raise exception 'Pending orders must be confirmed or shipped before marking delivered.';
  end if;

  if v_order.status = 'delivered' and v_new_status not in ('delivered', 'settled', 'returned_to_sender') then
    raise exception 'Delivered orders can only transition to settled or returned_to_sender (requested: %).', v_new_status;
  end if;

  if v_new_status = 'settled' and v_order.status not in ('delivered', 'settled') then
    raise exception 'Only delivered orders can be marked as settled (current: %).', v_order.status;
  end if;

  if v_new_status = 'returned_to_sender'
     and v_order.status not in ('confirmed', 'shipped', 'delivered', 'returned_to_sender') then
    raise exception 'Orders in status % cannot be marked returned_to_sender.', v_order.status;
  end if;

  v_new_ver_status := v_order.payment_verification_status;
  v_stock_restored_at := v_order.stock_restored_at;
  v_delivered_at := v_order.delivered_at;
  v_settled_at := v_order.settled_at;
  v_returned_at := v_order.returned_at;

  -- Preserve delivered_at when transitioning delivered -> settled and promote COD verification
  if v_new_status = 'delivered' then
    v_delivered_at := coalesce(v_order.delivered_at, v_now);
  elsif v_new_status = 'settled' then
    v_delivered_at := coalesce(v_order.delivered_at, v_now);
    v_settled_at := coalesce(v_order.settled_at, v_now);
    if v_order.payment_verification_status = 'pending_cod' then
      v_new_ver_status := 'verified';
    end if;
  elsif v_new_status = 'returned_to_sender' then
    v_returned_at := coalesce(v_order.returned_at, v_now);
  end if;

  -- Idempotent stock restoration on first transition into cancelled or returned_to_sender
  v_should_restore := (
    v_order.stock_restored_at is null
    and (
      (v_new_status = 'cancelled' and v_order.status <> 'cancelled')
      or (v_new_status = 'returned_to_sender' and v_order.status in ('confirmed', 'shipped', 'delivered'))
    )
  );

  if v_should_restore then
    for v_item in select * from jsonb_array_elements(coalesce(v_order.items, '[]'::jsonb))
    loop
      v_product_id := nullif(trim(coalesce(v_item ->> 'productId', v_item ->> 'product_id', '')), '');
      v_variant_id := nullif(trim(coalesce(v_item ->> 'variantId', v_item ->> 'variant_id', '')), '');
      v_qty := greatest(0, floor(coalesce((v_item ->> 'quantity')::numeric, 0))::integer);

      if v_product_id is not null and v_variant_id is not null and v_qty > 0 then
        v_stock_id := v_product_id || '_' || v_variant_id;
        update public.product_stock
        set stock = stock + v_qty,
            updated_at = v_now
        where id = v_stock_id;

        if found then
          v_restored_units := v_restored_units + v_qty;
        end if;
      end if;
    end loop;

    v_stock_restored_at := v_now;
  end if;

  update public.orders
  set status = v_new_status,
      payment_verification_status = v_new_ver_status,
      delivered_at = v_delivered_at,
      settled_at = v_settled_at,
      returned_at = v_returned_at,
      stock_restored_at = v_stock_restored_at,
      review_required = case
        when v_new_status in ('confirmed', 'shipped', 'delivered', 'settled', 'returned_to_sender', 'cancelled') then false
        else review_required
      end,
      notes = case
        when nullif(trim(coalesce(p_note, '')), '') is not null then trim(p_note)
        else notes
      end,
      updated_at = v_now
  where id = v_order.id
  returning * into v_order;

  -- Record courier return risk once when transitioning into returned_to_sender
  if v_new_status = 'returned_to_sender' and v_order.returned_at = v_now then
    v_customer_key := nullif(regexp_replace(coalesce(v_order.customer_phone, ''), '[^0-9]', '', 'g'), '');
    if v_customer_key is null then
      v_customer_key := nullif(lower(trim(coalesce(v_order.customer_email, ''))), '');
    end if;
    if v_customer_key is not null then
      perform public.record_customer_return_risk(v_customer_key, v_order.returned_at);
    end if;
  end if;

  return jsonb_build_object(
    'ok', true,
    'orderId', v_order.id,
    'orderNumber', v_order.order_number,
    'status', v_order.status,
    'paymentVerificationStatus', v_order.payment_verification_status,
    'restoredUnits', v_restored_units,
    'deliveredAt', v_order.delivered_at,
    'settledAt', v_order.settled_at,
    'returnedAt', v_order.returned_at,
    'stockRestoredAt', v_order.stock_restored_at
  );
end;
$$;

revoke all on function public.update_order_status_atomic(text, text, text) from public, anon;
grant execute on function public.update_order_status_atomic(text, text, text) to authenticated, service_role;

-- 10. Upgrade public.get_admin_order_analytics with 7-status breakdown
--     Preserves all existing return keys from Migration 003.
create or replace function public.get_admin_order_analytics(
  p_from timestamptz default null,
  p_to timestamptz default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_from timestamptz := coalesce(p_from, now() - interval '30 days');
  v_to timestamptz := coalesce(p_to, now());
  v_today_start timestamptz := date_trunc('day', now() at time zone 'UTC') at time zone 'UTC';
  v_month_start timestamptz := date_trunc('month', now() at time zone 'UTC') at time zone 'UTC';
  v_total_orders bigint := 0;
  v_total_revenue numeric := 0;
  v_today_orders bigint := 0;
  v_today_pending bigint := 0;
  v_today_confirmed bigint := 0;
  v_today_settled bigint := 0;
  v_today_returned bigint := 0;
  v_today_revenue numeric := 0;
  v_monthly_orders bigint := 0;
  v_monthly_pending bigint := 0;
  v_monthly_delivered bigint := 0;
  v_monthly_settled bigint := 0;
  v_monthly_returned bigint := 0;
  v_monthly_revenue numeric := 0;
  v_in_transit_count bigint := 0;
  v_total_customers bigint := 0;
  v_new_customers_in_range bigint := 0;
  v_range_total_orders bigint := 0;
  v_range_non_cancelled bigint := 0;
  v_range_revenue numeric := 0;
  v_range_discounts numeric := 0;
  v_status_breakdown jsonb;
  v_daily_series jsonb;
  v_top_products jsonb;
begin
  select
    count(*),
    coalesce(sum(total_bdt) filter (where status not in ('cancelled', 'returned_to_sender')), 0),
    count(*) filter (where created_at >= v_today_start),
    count(*) filter (where created_at >= v_today_start and status = 'pending'),
    count(*) filter (where created_at >= v_today_start and status = 'confirmed'),
    count(*) filter (where settled_at >= v_today_start),
    count(*) filter (where returned_at >= v_today_start),
    coalesce(sum(total_bdt) filter (where created_at >= v_today_start and status not in ('cancelled', 'returned_to_sender')), 0),
    count(*) filter (where created_at >= v_month_start),
    count(*) filter (where created_at >= v_month_start and status = 'pending'),
    count(*) filter (where created_at >= v_month_start and status in ('delivered', 'settled')),
    count(*) filter (where settled_at >= v_month_start),
    count(*) filter (where returned_at >= v_month_start),
    coalesce(sum(total_bdt) filter (where created_at >= v_month_start and status not in ('cancelled', 'returned_to_sender')), 0),
    count(*) filter (where status in ('confirmed', 'shipped'))
  into
    v_total_orders,
    v_total_revenue,
    v_today_orders,
    v_today_pending,
    v_today_confirmed,
    v_today_settled,
    v_today_returned,
    v_today_revenue,
    v_monthly_orders,
    v_monthly_pending,
    v_monthly_delivered,
    v_monthly_settled,
    v_monthly_returned,
    v_monthly_revenue,
    v_in_transit_count
  from public.orders;

  select
    count(*),
    count(*) filter (where created_at >= v_from and created_at <= v_to)
  into v_total_customers, v_new_customers_in_range
  from public.customers;

  select
    count(*),
    count(*) filter (where status not in ('cancelled', 'returned_to_sender')),
    coalesce(sum(total_bdt) filter (where status not in ('cancelled', 'returned_to_sender')), 0),
    coalesce(sum(discount_bdt) filter (where status not in ('cancelled', 'returned_to_sender')), 0),
    jsonb_build_object(
      'pending', count(*) filter (where status = 'pending'),
      'confirmed', count(*) filter (where status = 'confirmed'),
      'shipped', count(*) filter (where status = 'shipped'),
      'delivered', count(*) filter (where status = 'delivered'),
      'settled', count(*) filter (where status = 'settled'),
      'returned_to_sender', count(*) filter (where status = 'returned_to_sender'),
      'cancelled', count(*) filter (where status = 'cancelled')
    )
  into
    v_range_total_orders,
    v_range_non_cancelled,
    v_range_revenue,
    v_range_discounts,
    v_status_breakdown
  from public.orders
  where created_at >= v_from and created_at <= v_to;

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'day', d.day_key,
        'orders', d.order_count,
        'revenue', d.revenue_sum
      )
      order by d.day_key asc
    ),
    '[]'::jsonb
  )
  into v_daily_series
  from (
    select
      to_char(created_at at time zone 'UTC', 'YYYY-MM-DD') as day_key,
      count(*) as order_count,
      coalesce(sum(total_bdt), 0) as revenue_sum
    from public.orders
    where created_at >= v_from
      and created_at <= v_to
      and status not in ('cancelled', 'returned_to_sender')
    group by 1
  ) d;

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'productId', p.product_id,
        'titleBn', p.title_bn,
        'titleEn', p.title_en,
        'units', p.units_sold,
        'revenue', p.rev_sum
      )
    ),
    '[]'::jsonb
  )
  into v_top_products
  from (
    select
      coalesce(it ->> 'productId', 'unknown') as product_id,
      max(coalesce(it ->> 'titleBn', '')) as title_bn,
      max(coalesce(it ->> 'titleEn', '')) as title_en,
      sum(greatest(1, coalesce((it ->> 'quantity')::integer, 1))) as units_sold,
      sum(
        greatest(0, coalesce((it ->> 'unitPriceBDT')::numeric, 0))
        * greatest(1, coalesce((it ->> 'quantity')::integer, 1))
      ) as rev_sum
    from public.orders o,
      lateral jsonb_array_elements(coalesce(o.items, '[]'::jsonb)) as it
    where o.created_at >= v_from
      and o.created_at <= v_to
      and o.status not in ('cancelled', 'returned_to_sender')
    group by 1
    order by units_sold desc, rev_sum desc
    limit 8
  ) p;

  return jsonb_build_object(
    'totalOrders', v_total_orders,
    'totalRevenue', v_total_revenue,
    'todayOrders', v_today_orders,
    'todayPending', v_today_pending,
    'todayConfirmed', v_today_confirmed,
    'todaySettled', v_today_settled,
    'todayReturned', v_today_returned,
    'todayRevenue', v_today_revenue,
    'monthlyOrders', v_monthly_orders,
    'monthlyPending', v_monthly_pending,
    'monthlyDelivered', v_monthly_delivered,
    'monthlySettled', v_monthly_settled,
    'monthlyReturned', v_monthly_returned,
    'monthlyRevenue', v_monthly_revenue,
    'inTransitCount', v_in_transit_count,
    'totalCustomers', v_total_customers,
    'newCustomersInRange', v_new_customers_in_range,
    'rangeTotalOrders', v_range_total_orders,
    'rangeNonCancelledOrders', v_range_non_cancelled,
    'rangeRevenue', v_range_revenue,
    'rangeDiscounts', v_range_discounts,
    'statusBreakdown', coalesce(
      v_status_breakdown,
      '{"pending":0,"confirmed":0,"shipped":0,"delivered":0,"settled":0,"returned_to_sender":0,"cancelled":0}'::jsonb
    ),
    'dailySeries', v_daily_series,
    'topProducts', v_top_products
  );
end;
$$;

revoke all on function public.get_admin_order_analytics(timestamptz, timestamptz) from public, anon, authenticated;
grant execute on function public.get_admin_order_analytics(timestamptz, timestamptz) to service_role;

-- 11. Reload PostgREST schema cache
notify pgrst, 'reload schema';
