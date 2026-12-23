-- ============================================================================
-- Migration 20261223015000: AppX v2.0 Structural Parity
-- Purpose (idempotent, forward-only, zero data loss):
--   1. Create missing core tables to reach full 20-table parity:
--      - public.customer_risk_flags (green / yellow / red risk grading)
--      - public.sms_logs (SSLWireless / BulkSMSBD / Webhook delivery log)
--   2. Add orders risk-review columns (review_required, review_reason,
--      review_action) and expand shipping_zone CHECK to support 3 zones
--      ('dhaka', 'sub_dhaka', 'outside_dhaka').
--   3. Add public.manage_admin_account_by_email(...) RPC for email-based
--      admin provisioning synced with public.client_access_control.
--   4. Add public.update_order_status_atomic(...) RPC that validates order
--      transitions and atomically restores variant stock when cancelled.
--   5. Ensure idempotent storage buckets ('fuglu-media' public,
--      'order-payment-proofs' private) when storage schema privileges permit.
--   6. Apply strict RLS + least-privilege GRANTs + NOTIFY pgrst reload.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. public.customer_risk_flags (Admin-only risk grading: green/yellow/red)
-- ----------------------------------------------------------------------------
create table if not exists public.customer_risk_flags (
  customer_key text primary key,
  flag text not null default 'green'
    check (flag in ('green', 'yellow', 'red')),
  note text not null default '',
  updated_by text,
  updated_at timestamptz not null default now()
);

alter table public.customer_risk_flags enable row level security;

drop policy if exists "customer_risk_flags_admin_read" on public.customer_risk_flags;
create policy "customer_risk_flags_admin_read"
  on public.customer_risk_flags
  for select
  to authenticated
  using (public.is_app_admin());

drop policy if exists "customer_risk_flags_admin_write" on public.customer_risk_flags;
create policy "customer_risk_flags_admin_write"
  on public.customer_risk_flags
  for all
  to authenticated
  using (public.is_app_admin())
  with check (public.is_app_admin());

-- ----------------------------------------------------------------------------
-- 2. public.sms_logs (Server-written SMS delivery audit log)
-- ----------------------------------------------------------------------------
create table if not exists public.sms_logs (
  id uuid primary key default gen_random_uuid(),
  order_number text,
  template text not null default 'order_notification',
  recipient text not null,
  provider text not null default 'unconfigured',
  status text not null default 'skipped'
    check (status in ('sent', 'failed', 'skipped', 'queued')),
  provider_message_id text,
  attempts integer not null default 1,
  last_error text,
  created_at timestamptz not null default now()
);

create index if not exists idx_sms_logs_created_at
  on public.sms_logs (created_at desc);

create index if not exists idx_sms_logs_order_number
  on public.sms_logs (order_number);

alter table public.sms_logs enable row level security;

drop policy if exists "sms_logs_admin_read" on public.sms_logs;
create policy "sms_logs_admin_read"
  on public.sms_logs
  for select
  to authenticated
  using (public.is_app_admin());

-- ----------------------------------------------------------------------------
-- 3. Expand public.orders with risk-review columns & 3-zone shipping CHECK
-- ----------------------------------------------------------------------------
alter table public.orders
  add column if not exists review_required boolean not null default false,
  add column if not exists review_reason text,
  add column if not exists review_action text;

create index if not exists idx_orders_review_required
  on public.orders (review_required, created_at desc);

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
      and pg_get_constraintdef(c.oid) ilike '%shipping_zone%'
  loop
    execute format('alter table public.orders drop constraint if exists %I', v_con.conname);
  end loop;

  alter table public.orders
    add constraint orders_shipping_zone_check
    check (shipping_zone in ('dhaka', 'sub_dhaka', 'outside_dhaka'));
end;
$$;

-- ----------------------------------------------------------------------------
-- 4. public.manage_admin_account_by_email(...) RPC
-- ----------------------------------------------------------------------------
create or replace function public.manage_admin_account_by_email(
  p_email text,
  p_role text default 'admin',
  p_action text default 'upsert',
  p_display_name text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_caller_uid uuid := auth.uid();
  v_clean_email text := lower(trim(coalesce(p_email, '')));
  v_clean_role text := lower(trim(coalesce(p_role, '')));
  v_clean_action text := lower(trim(coalesce(p_action, 'upsert')));
  v_sync jsonb;
begin
  if auth.role() = 'anon' then
    raise exception 'Authentication required.';
  end if;

  if v_caller_uid is not null and not public.is_app_super_admin() then
    raise exception 'Only a verified super_admin or service_role can manage administrator accounts.';
  end if;

  if v_clean_email = '' or v_clean_email not like '%@%.%' then
    raise exception 'A valid administrator email address is required.';
  end if;

  if v_clean_action in ('delete', 'remove') then
    delete from public.client_access_control where email = v_clean_email;
    select public.sync_all_client_access() into v_sync;
    return jsonb_build_object('ok', true, 'action', 'delete', 'email', v_clean_email, 'sync', v_sync);
  end if;

  if v_clean_action = 'disable' then
    update public.client_access_control
    set is_active = false, updated_at = now()
    where email = v_clean_email;
    select public.sync_all_client_access() into v_sync;
    return jsonb_build_object('ok', true, 'action', 'disable', 'email', v_clean_email, 'sync', v_sync);
  end if;

  if v_clean_role not in ('super_admin', 'admin', 'manager') then
    raise exception 'Invalid role: %. Allowed roles are super_admin, admin, and manager.', coalesce(p_role, 'null');
  end if;

  insert into public.client_access_control (email, role, is_active, display_name, updated_at)
  values (v_clean_email, v_clean_role, true, nullif(trim(coalesce(p_display_name, '')), ''), now())
  on conflict (email) do update
    set role = excluded.role,
        is_active = true,
        display_name = coalesce(excluded.display_name, public.client_access_control.display_name),
        updated_at = now();

  select public.sync_all_client_access() into v_sync;
  return jsonb_build_object(
    'ok', true,
    'action', 'upsert',
    'email', v_clean_email,
    'role', v_clean_role,
    'sync', v_sync
  );
end;
$$;

revoke all on function public.manage_admin_account_by_email(text, text, text, text) from public, anon;
grant execute on function public.manage_admin_account_by_email(text, text, text, text) to authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 5. public.update_order_status_atomic(...) RPC (atomic stock restore on cancel)
-- ----------------------------------------------------------------------------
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
  v_item jsonb;
  v_product_id text;
  v_variant_id text;
  v_qty integer;
  v_stock_id text;
  v_restored_units integer := 0;
begin
  if auth.role() = 'anon' then
    raise exception 'Authentication required.';
  end if;

  if auth.uid() is not null and not public.is_app_admin() then
    raise exception 'Admin privileges required to update order status.';
  end if;

  if v_new_status not in ('pending', 'confirmed', 'shipped', 'delivered', 'cancelled') then
    raise exception 'Invalid order status: %.', coalesce(p_new_status, 'null');
  end if;

  select * into v_order
  from public.orders
  where id = p_order_id or order_number = p_order_id
  for update;

  if not found then
    raise exception 'Order % not found.', p_order_id;
  end if;

  if v_order.status = 'cancelled' and v_new_status <> 'cancelled' then
    raise exception 'Cancelled orders cannot transition back to %.', v_new_status;
  end if;

  -- Restore variant stock atomically ONLY when transitioning into cancelled for the first time
  if v_new_status = 'cancelled' and v_order.status <> 'cancelled' then
    for v_item in select * from jsonb_array_elements(coalesce(v_order.items, '[]'::jsonb))
    loop
      v_product_id := nullif(trim(coalesce(v_item ->> 'productId', v_item ->> 'product_id', '')), '');
      v_variant_id := nullif(trim(coalesce(v_item ->> 'variantId', v_item ->> 'variant_id', '')), '');
      v_qty := greatest(0, floor(coalesce((v_item ->> 'quantity')::numeric, 0))::integer);

      if v_product_id is not null and v_variant_id is not null and v_qty > 0 then
        v_stock_id := v_product_id || '_' || v_variant_id;
        update public.product_stock
        set stock = stock + v_qty,
            updated_at = now()
        where id = v_stock_id;

        if found then
          v_restored_units := v_restored_units + v_qty;
        end if;
      end if;
    end loop;
  end if;

  update public.orders
  set status = v_new_status,
      review_required = case
        when v_new_status in ('confirmed', 'shipped', 'delivered', 'cancelled') then false
        else review_required
      end,
      notes = case
        when nullif(trim(coalesce(p_note, '')), '') is not null then trim(p_note)
        else notes
      end,
      updated_at = now()
  where id = v_order.id
  returning * into v_order;

  return jsonb_build_object(
    'ok', true,
    'orderId', v_order.id,
    'orderNumber', v_order.order_number,
    'status', v_order.status,
    'restoredUnits', v_restored_units
  );
end;
$$;

revoke all on function public.update_order_status_atomic(text, text, text) from public, anon;
grant execute on function public.update_order_status_atomic(text, text, text) to authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 6. Idempotent Storage Buckets (safe if storage schema permissions vary)
-- ----------------------------------------------------------------------------
do $$
begin
  if exists (
    select 1 from information_schema.tables
    where table_schema = 'storage' and table_name = 'buckets'
  ) then
    insert into storage.buckets (id, name, public)
    values ('fuglu-media', 'fuglu-media', true)
    on conflict (id) do update set public = true;

    insert into storage.buckets (id, name, public)
    values ('order-payment-proofs', 'order-payment-proofs', false)
    on conflict (id) do nothing;
  end if;
exception
  when insufficient_privilege then
    raise notice 'Skipped storage.buckets creation (insufficient privilege). Worker auto-creates on HTTP 404.';
  when others then
    raise notice 'Skipped storage.buckets creation (%).', sqlerrm;
end;
$$;

-- ----------------------------------------------------------------------------
-- 6b. Update place_order_atomic(...) for 3-zone shipping ('sub_dhaka')
--     Preserves exact 16-argument signature from Migration 003.
-- ----------------------------------------------------------------------------
create or replace function public.place_order_atomic(
  p_order_id text,
  p_order_number text,
  p_customer_uid uuid,
  p_customer_name text,
  p_customer_phone text,
  p_customer_email text,
  p_address text,
  p_city text,
  p_shipping_zone text,
  p_items jsonb,
  p_payment_method text,
  p_payment_reference text,
  p_payment_verification_status text,
  p_notes text,
  p_promo_code text default null,
  p_idempotency_key text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_clean_idem text := nullif(trim(coalesce(p_idempotency_key, '')), '');
  v_existing_order public.orders;
  v_item jsonb;
  v_product_id text;
  v_variant_id text;
  v_promo_page_id text;
  v_req_color text;
  v_qty integer;
  v_stock_id text;
  v_current_stock integer;
  v_new_stock integer;
  v_product_row public.products;
  v_variant_obj jsonb;
  v_updated_variants jsonb;
  v_base_price numeric(12, 2);
  v_offer_price numeric(12, 2);
  v_price_delta numeric(12, 2);
  v_unit_price numeric(12, 2);
  v_variant_label text;
  v_variant_sku text;
  v_variant_color text;
  v_variant_color_bn text;
  v_variant_color_hex text;
  v_variant_size text;
  v_enriched_items jsonb := '[]'::jsonb;
  v_subtotal_bdt numeric(12, 2) := 0;
  v_discount_bdt numeric(12, 2) := 0;
  v_discounted_sub numeric(12, 2) := 0;
  v_delivery_fee_bdt numeric(12, 2) := 0;
  v_total_bdt numeric(12, 2) := 0;
  v_clean_promo text := nullif(upper(trim(coalesce(p_promo_code, ''))), '');
  v_promo_row public.promo_codes;
  v_public_settings jsonb;
  v_cms jsonb;
  v_dhaka_fee numeric(12, 2) := 70;
  v_sub_dhaka_fee numeric(12, 2) := 100;
  v_outside_fee numeric(12, 2) := 130;
  v_free_threshold numeric(12, 2) := 5000;
  v_invoice_number text := 'INV-' || p_order_number;
  v_ver_status text := coalesce(nullif(trim(coalesce(p_payment_verification_status, '')), ''), 'pending_cod');
  v_created_at timestamptz := now();
begin
  if v_clean_idem is not null then
    select * into v_existing_order from public.orders where idempotency_key = v_clean_idem limit 1;
    if found then
      return jsonb_build_object(
        'duplicate', true,
        'id', v_existing_order.id,
        'orderNumber', v_existing_order.order_number,
        'invoiceNumber', v_existing_order.invoice_number,
        'customerUid', v_existing_order.customer_uid,
        'customerName', v_existing_order.customer_name,
        'customerPhone', v_existing_order.customer_phone,
        'customerEmail', v_existing_order.customer_email,
        'address', v_existing_order.address,
        'city', v_existing_order.city,
        'shippingZone', v_existing_order.shipping_zone,
        'items', v_existing_order.items,
        'subtotalBDT', v_existing_order.subtotal_bdt,
        'discountBDT', v_existing_order.discount_bdt,
        'promoCode', v_existing_order.promo_code,
        'deliveryFeeBDT', v_existing_order.delivery_fee_bdt,
        'totalBDT', v_existing_order.total_bdt,
        'paymentMethod', v_existing_order.payment_method,
        'paymentReference', v_existing_order.payment_reference,
        'paymentVerificationStatus', v_existing_order.payment_verification_status,
        'status', v_existing_order.status,
        'notes', v_existing_order.notes,
        'createdAt', v_existing_order.created_at
      );
    end if;
  end if;

  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'Shopping bag must contain at least one item.';
  end if;

  if jsonb_array_length(p_items) > 50 then
    raise exception 'Shopping bag cannot exceed 50 line items.';
  end if;

  if p_shipping_zone not in ('dhaka', 'sub_dhaka', 'outside_dhaka') then
    raise exception 'Invalid shipping zone: %.', coalesce(p_shipping_zone, 'null');
  end if;

  if p_payment_method not in ('cod', 'bkash', 'nagad', 'rocket', 'card') then
    raise exception 'Invalid payment method: %.', coalesce(p_payment_method, 'null');
  end if;

  for v_item in select * from jsonb_array_elements(p_items)
  loop
    v_product_id := trim(coalesce(v_item ->> 'productId', ''));
    v_variant_id := trim(coalesce(v_item ->> 'variantId', ''));
    v_promo_page_id := nullif(trim(coalesce(v_item ->> 'promoPageId', '')), '');
    v_req_color := nullif(trim(coalesce(v_item ->> 'color', '')), '');
    v_qty := greatest(1, least(20, coalesce((v_item ->> 'quantity')::integer, 1)));
    v_stock_id := v_product_id || '_' || v_variant_id;

    if v_product_id = '' or v_variant_id = '' then
      raise exception 'Invalid product or variant identifier in checkout payload.';
    end if;

    select * into v_product_row from public.products where id = v_product_id for update;
    if not found or v_product_row.is_active is false then
      raise exception 'Product % is unavailable or inactive.', v_product_id;
    end if;

    select elem into v_variant_obj
    from jsonb_array_elements(coalesce(v_product_row.variants, '[]'::jsonb)) as elem
    where elem ->> 'id' = v_variant_id
    limit 1;

    if v_variant_obj is null then
      raise exception 'Selected variation % was not found for product %.', v_variant_id, v_product_id;
    end if;

    select stock into v_current_stock from public.product_stock where id = v_stock_id for update;
    if not found then
      raise exception 'Inventory record missing for %.', v_stock_id;
    end if;
    if v_current_stock < v_qty then
      raise exception 'Insufficient stock for product % (available: %, requested: %).', v_product_id, v_current_stock, v_qty;
    end if;

    v_new_stock := v_current_stock - v_qty;
    update public.product_stock set stock = v_new_stock, updated_at = now() where id = v_stock_id;

    select jsonb_agg(
      case when (elem ->> 'id') = v_variant_id
        then jsonb_set(elem, '{stock}', to_jsonb(v_new_stock), true)
        else elem
      end
    ) into v_updated_variants
    from jsonb_array_elements(coalesce(v_product_row.variants, '[]'::jsonb)) as elem;

    update public.products
    set variants = coalesce(v_updated_variants, v_product_row.variants), updated_at = now()
    where id = v_product_id;

    v_base_price := v_product_row.price_bdt;
    if v_promo_page_id is not null then
      select offer_price_bdt into v_offer_price
      from public.promo_pages
      where id = v_promo_page_id and product_id = v_product_id and is_published = true
      limit 1;
      if not found then
        raise exception 'Promotional offer % is inactive or does not match product %.', v_promo_page_id, v_product_id;
      end if;
      if v_offer_price > 0 then v_base_price := v_offer_price; end if;
    end if;

    v_price_delta := coalesce((v_variant_obj ->> 'priceDeltaBDT')::numeric, 0);
    v_unit_price := greatest(1, round(v_base_price + v_price_delta));
    v_subtotal_bdt := v_subtotal_bdt + (v_unit_price * v_qty);

    v_variant_label := coalesce(nullif(v_variant_obj ->> 'labelEn', ''), nullif(v_variant_obj ->> 'labelBn', ''), 'Standard');
    v_variant_sku := coalesce(nullif(v_variant_obj ->> 'sku', ''), v_product_row.sku);
    v_variant_color := coalesce(v_req_color, nullif(v_variant_obj ->> 'color', ''));
    v_variant_color_bn := nullif(v_variant_obj ->> 'colorBn', '');
    v_variant_color_hex := nullif(v_variant_obj ->> 'colorHex', '');
    v_variant_size := nullif(v_variant_obj ->> 'size', '');

    v_enriched_items := v_enriched_items || jsonb_build_array(
      jsonb_strip_nulls(
        jsonb_build_object(
          'productId', v_product_id,
          'variantId', v_variant_id,
          'titleBn', v_product_row.title_bn,
          'titleEn', v_product_row.title_en,
          'variantLabel', v_variant_label,
          'color', v_variant_color,
          'colorBn', v_variant_color_bn,
          'colorHex', v_variant_color_hex,
          'size', v_variant_size,
          'sku', v_variant_sku,
          'unitPriceBDT', v_unit_price,
          'quantity', v_qty
        )
      )
    );
  end loop;

  if v_clean_promo is not null then
    select * into v_promo_row from public.promo_codes where upper(code) = v_clean_promo for update;
    if not found or v_promo_row.is_active is false then raise exception 'Invalid or inactive promo code.'; end if;
    if now() < v_promo_row.starts_at then raise exception 'This promo code is not active yet.'; end if;
    if now() > v_promo_row.expires_at then raise exception 'This promo code has expired.'; end if;
    if v_promo_row.usage_limit is not null and v_promo_row.usage_limit > 0 and v_promo_row.used_count >= v_promo_row.usage_limit then
      raise exception 'Promo code usage limit has been reached.';
    end if;
    if v_subtotal_bdt < coalesce(v_promo_row.min_order_bdt, 0) then
      raise exception 'Minimum order amount not met for promo code %.', v_clean_promo;
    end if;

    v_discount_bdt := round((v_subtotal_bdt * v_promo_row.discount_percent) / 100.0);
    if v_promo_row.max_discount_bdt is not null and v_promo_row.max_discount_bdt > 0 then
      v_discount_bdt := least(v_discount_bdt, v_promo_row.max_discount_bdt);
    end if;
    v_discount_bdt := least(v_subtotal_bdt, greatest(0, v_discount_bdt));
    update public.promo_codes set used_count = used_count + 1, updated_at = now() where id = v_promo_row.id;
  end if;

  select value into v_public_settings from public.site_settings where key = 'public' limit 1;
  v_cms := coalesce(v_public_settings -> 'cms', '{}'::jsonb);
  v_dhaka_fee := greatest(0, coalesce((v_cms ->> 'dhakaDeliveryFee')::numeric, 70));
  v_sub_dhaka_fee := greatest(0, coalesce((v_cms ->> 'subDhakaDeliveryFee')::numeric, 100));
  v_outside_fee := greatest(0, coalesce((v_cms ->> 'outsideDhakaDeliveryFee')::numeric, 130));
  v_free_threshold := greatest(0, coalesce((v_cms ->> 'freeShippingThreshold')::numeric, 5000));

  v_discounted_sub := greatest(0, v_subtotal_bdt - v_discount_bdt);
  if v_discounted_sub <= 0 or (v_free_threshold > 0 and v_discounted_sub >= v_free_threshold) then
    v_delivery_fee_bdt := 0;
  elsif p_shipping_zone = 'dhaka' then
    v_delivery_fee_bdt := v_dhaka_fee;
  elsif p_shipping_zone = 'sub_dhaka' then
    v_delivery_fee_bdt := v_sub_dhaka_fee;
  else
    v_delivery_fee_bdt := v_outside_fee;
  end if;

  v_total_bdt := v_discounted_sub + v_delivery_fee_bdt;

  insert into public.orders (
    id, order_number, invoice_number, customer_uid, customer_name, customer_phone, customer_email,
    address, city, shipping_zone, items, subtotal_bdt, discount_bdt, promo_code,
    delivery_fee_bdt, total_bdt, payment_method, payment_reference,
    payment_verification_status, idempotency_key, status, notes, created_at, updated_at
  ) values (
    p_order_id, p_order_number, v_invoice_number, p_customer_uid,
    trim(p_customer_name), trim(p_customer_phone), nullif(trim(coalesce(p_customer_email, '')), ''),
    trim(p_address), trim(p_city), p_shipping_zone, v_enriched_items,
    v_subtotal_bdt, v_discount_bdt, v_clean_promo, v_delivery_fee_bdt, v_total_bdt,
    p_payment_method, nullif(trim(coalesce(p_payment_reference, '')), ''),
    v_ver_status, v_clean_idem, 'pending', nullif(trim(coalesce(p_notes, '')), ''),
    v_created_at, v_created_at
  );

  return jsonb_build_object(
    'duplicate', false,
    'id', p_order_id,
    'orderNumber', p_order_number,
    'invoiceNumber', v_invoice_number,
    'customerUid', p_customer_uid,
    'customerName', trim(p_customer_name),
    'customerPhone', trim(p_customer_phone),
    'customerEmail', nullif(trim(coalesce(p_customer_email, '')), ''),
    'address', trim(p_address),
    'city', trim(p_city),
    'shippingZone', p_shipping_zone,
    'items', v_enriched_items,
    'subtotalBDT', v_subtotal_bdt,
    'discountBDT', v_discount_bdt,
    'promoCode', v_clean_promo,
    'deliveryFeeBDT', v_delivery_fee_bdt,
    'totalBDT', v_total_bdt,
    'paymentMethod', p_payment_method,
    'paymentReference', nullif(trim(coalesce(p_payment_reference, '')), ''),
    'paymentVerificationStatus', v_ver_status,
    'status', 'pending',
    'notes', nullif(trim(coalesce(p_notes, '')), ''),
    'createdAt', v_created_at
  );
end;
$$;

revoke all on function public.place_order_atomic(
  text, text, uuid, text, text, text, text, text, text,
  jsonb, text, text, text, text, text, text
) from public, anon, authenticated;
grant execute on function public.place_order_atomic(
  text, text, uuid, text, text, text, text, text, text,
  jsonb, text, text, text, text, text, text
) to service_role;

-- ----------------------------------------------------------------------------
-- 7. Least-Privilege GRANTs & Schema Cache Reload
-- ----------------------------------------------------------------------------
revoke all on table public.customer_risk_flags from public, anon;
grant select, insert, update, delete on table public.customer_risk_flags to authenticated, service_role;

revoke all on table public.sms_logs from public, anon;
revoke insert, update, delete, truncate on table public.sms_logs from authenticated;
grant select on table public.sms_logs to authenticated;
grant select, insert, update, delete on table public.sms_logs to service_role;

notify pgrst, 'reload schema';
