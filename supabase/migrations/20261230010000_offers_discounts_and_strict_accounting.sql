-- ============================================================================
-- Migration 20261230010000 (Migration 023): Offers Page Flag, Split Discounts
--   & Strict Paid-and-Delivered Revenue Accounting
-- Brand: DP Fashion (New Digital Point)
-- Purpose (idempotent, forward-only, zero data loss):
--   1. Add public.products.in_offer_page boolean not null default false and
--      partial index public.idx_products_in_offer_page.
--   2. Add split discount tracking columns on public.orders:
--      category_discount_bdt, promo_discount_bdt, discount_cap_applied.
--   3. Upgrade public.save_product_atomic(p_product jsonb, p_variants jsonb)
--      to preserve Migration 020 text[] casting (tags, sizes, colors) and
--      persist in_offer_page.
--   4. Upgrade public.place_order_atomic(...) (exact 16-arg signature) with:
--      - Authoritative category/subcategory discounts from
--        site_settings.public.cms.discountSettings
--      - 4-mode stackingMode (stack_all, best_only, promo_only, category_only)
--        with sequential compounding on stack_all
--      - Global maxTotalDiscountBDT cap (sets discount_cap_applied)
--      - Offer-item exemptions (in_offer_page / published promo page)
--      - Graceful fallback on stale/inactive optional promoPageId
--      - Valid color/shade handling across all categories ignoring n/a/na/none
--   5. Upgrade public.get_admin_order_analytics(p_from, p_to) to count revenue
--      ONLY when status = 'settled' or (status = 'delivered' and
--      payment_verification_status = 'verified').
--   6. Reload PostgREST schema cache.
-- ============================================================================

-- 1. Offers page product flag + partial index
alter table public.products
  add column if not exists in_offer_page boolean not null default false;

create index if not exists idx_products_in_offer_page
  on public.products (id)
  where in_offer_page = true and is_active = true;

-- 2. Split discount tracking columns on public.orders
alter table public.orders
  add column if not exists category_discount_bdt numeric(12, 2) not null default 0,
  add column if not exists promo_discount_bdt numeric(12, 2) not null default 0,
  add column if not exists discount_cap_applied boolean not null default false;

-- 3. Upgrade public.save_product_atomic to persist in_offer_page + text[] casts
create or replace function public.save_product_atomic(
  p_product jsonb,
  p_variants jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_prod_id text := nullif(trim(coalesce(p_product ->> 'id', '')), '');
  v_cat_id text := nullif(trim(coalesce(p_product ->> 'category_id', '')), '');
  v_variants jsonb := coalesce(p_variants, '[]'::jsonb);
  v_var jsonb;
  v_var_id text;
  v_var_ids text[] := '{}';
  v_stock integer;
  v_tags text[] := '{}';
  v_sizes text[] := '{}';
  v_colors text[] := '{}';
  v_in_offer_page boolean := coalesce((p_product ->> 'in_offer_page')::boolean, false);
begin
  if v_prod_id is null then
    raise exception 'Product ID is required.';
  end if;

  if v_cat_id is null then
    raise exception 'Category ID is required.';
  end if;

  if jsonb_typeof(v_variants) <> 'array' then
    raise exception 'Product variants must be a JSON array.';
  end if;

  for v_var in select * from jsonb_array_elements(v_variants)
  loop
    v_var_id := nullif(trim(coalesce(v_var ->> 'id', '')), '');
    if v_var_id is null then
      raise exception 'Every product variant must define a non-empty id.';
    end if;
    if v_var_id = any(v_var_ids) then
      raise exception 'Duplicate variant ID detected: %.', v_var_id;
    end if;
    v_var_ids := array_append(v_var_ids, v_var_id);
  end loop;

  -- Deduplicated, trimmed text[] casting (preserves Migration 020 42804 fix)
  if jsonb_typeof(p_product -> 'tags') = 'array' then
    select coalesce(array_agg(distinct trim(val)), '{}') into v_tags
    from jsonb_array_elements_text(p_product -> 'tags') as val
    where trim(val) <> '';
  end if;

  if jsonb_typeof(p_product -> 'sizes') = 'array' then
    select coalesce(array_agg(distinct trim(val)), '{}') into v_sizes
    from jsonb_array_elements_text(p_product -> 'sizes') as val
    where trim(val) <> '';
  end if;

  if jsonb_typeof(p_product -> 'colors') = 'array' then
    select coalesce(array_agg(distinct trim(val)), '{}') into v_colors
    from jsonb_array_elements_text(p_product -> 'colors') as val
    where trim(val) <> '';
  end if;

  insert into public.products (
    id,
    category_id,
    subcategory_id,
    slug,
    title_bn,
    title_en,
    subtitle_bn,
    subtitle_en,
    description_bn,
    description_en,
    seo_title,
    seo_description,
    tags,
    sizes,
    colors,
    color_options,
    sku,
    price_bdt,
    compare_at_price_bdt,
    images,
    promo_video_url,
    variants,
    featured,
    in_offer_page,
    is_active,
    updated_at
  ) values (
    v_prod_id,
    v_cat_id,
    nullif(trim(coalesce(p_product ->> 'subcategory_id', '')), ''),
    coalesce(nullif(trim(coalesce(p_product ->> 'slug', '')), ''), v_prod_id),
    coalesce(p_product ->> 'title_bn', ''),
    coalesce(p_product ->> 'title_en', ''),
    coalesce(p_product ->> 'subtitle_bn', ''),
    coalesce(p_product ->> 'subtitle_en', ''),
    coalesce(p_product ->> 'description_bn', ''),
    coalesce(p_product ->> 'description_en', ''),
    coalesce(p_product ->> 'seo_title', ''),
    coalesce(p_product ->> 'seo_description', ''),
    v_tags,
    v_sizes,
    v_colors,
    coalesce(p_product -> 'color_options', '[]'::jsonb),
    coalesce(nullif(trim(coalesce(p_product ->> 'sku', '')), ''), 'DP-' || right(v_prod_id, 6)),
    greatest(1, coalesce((p_product ->> 'price_bdt')::numeric, 1)),
    case
      when p_product ? 'compare_at_price_bdt' and p_product ->> 'compare_at_price_bdt' is not null
        then (p_product ->> 'compare_at_price_bdt')::numeric
      else null
    end,
    coalesce(p_product -> 'images', '[]'::jsonb),
    nullif(trim(coalesce(p_product ->> 'promo_video_url', '')), ''),
    v_variants,
    coalesce((p_product ->> 'featured')::boolean, false),
    v_in_offer_page,
    coalesce((p_product ->> 'is_active')::boolean, true),
    now()
  )
  on conflict (id) do update
  set category_id = excluded.category_id,
      subcategory_id = excluded.subcategory_id,
      slug = excluded.slug,
      title_bn = excluded.title_bn,
      title_en = excluded.title_en,
      subtitle_bn = excluded.subtitle_bn,
      subtitle_en = excluded.subtitle_en,
      description_bn = excluded.description_bn,
      description_en = excluded.description_en,
      seo_title = excluded.seo_title,
      seo_description = excluded.seo_description,
      tags = excluded.tags,
      sizes = excluded.sizes,
      colors = excluded.colors,
      color_options = excluded.color_options,
      sku = excluded.sku,
      price_bdt = excluded.price_bdt,
      compare_at_price_bdt = excluded.compare_at_price_bdt,
      images = excluded.images,
      promo_video_url = excluded.promo_video_url,
      variants = excluded.variants,
      featured = excluded.featured,
      in_offer_page = excluded.in_offer_page,
      is_active = excluded.is_active,
      updated_at = now();

  delete from public.product_stock
  where product_id = v_prod_id
    and not (variant_id = any(v_var_ids));

  for v_var in select * from jsonb_array_elements(v_variants)
  loop
    v_var_id := trim(v_var ->> 'id');
    v_stock := greatest(0, floor(coalesce((v_var ->> 'stock')::numeric, 0))::integer);

    insert into public.product_stock (id, product_id, variant_id, stock, updated_at)
    values (v_prod_id || '_' || v_var_id, v_prod_id, v_var_id, v_stock, now())
    on conflict (id) do update
    set product_id = excluded.product_id,
        variant_id = excluded.variant_id,
        stock = excluded.stock,
        updated_at = now();
  end loop;

  return jsonb_build_object(
    'ok', true,
    'productId', v_prod_id,
    'inOfferPage', v_in_offer_page,
    'variantCount', coalesce(array_length(v_var_ids, 1), 0)
  );
end;
$$;

revoke all on function public.save_product_atomic(jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.save_product_atomic(jsonb, jsonb) to service_role;

-- 4. Upgrade public.place_order_atomic (exact 16-arg signature)
--    Adds category/subcategory discounts, 4-mode stackingMode, maxTotalDiscountBDT,
--    offer exemptions, graceful stale promoPageId fallback, and color N/A cleanup.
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
  v_line_total numeric(12, 2);
  v_is_offer_item boolean;
  v_variant_label text;
  v_variant_sku text;
  v_variant_color text;
  v_variant_color_bn text;
  v_variant_color_hex text;
  v_variant_size text;
  v_enriched_items jsonb := '[]'::jsonb;
  v_subtotal_bdt numeric(12, 2) := 0;
  v_raw_category_discount_bdt numeric(12, 2) := 0;
  v_category_discount_bdt numeric(12, 2) := 0;
  v_raw_promo_discount_bdt numeric(12, 2) := 0;
  v_promo_discount_bdt numeric(12, 2) := 0;
  v_discount_bdt numeric(12, 2) := 0;
  v_discount_cap_applied boolean := false;
  v_discounted_sub numeric(12, 2) := 0;
  v_delivery_fee_bdt numeric(12, 2) := 0;
  v_total_bdt numeric(12, 2) := 0;
  v_clean_promo text := nullif(upper(trim(coalesce(p_promo_code, ''))), '');
  v_promo_row public.promo_codes;
  v_promo_found boolean := false;
  v_public_settings jsonb;
  v_cms jsonb;
  v_discount_settings jsonb;
  v_discount_enabled boolean := true;
  v_stacking_mode text := 'stack_all';
  v_max_total_discount numeric(12, 2) := 0;
  v_exempt_offer_items boolean := true;
  v_cat_rules jsonb;
  v_rule jsonb;
  v_rule_pct numeric(12, 4);
  v_rule_flat numeric(12, 2);
  v_rule_enabled boolean;
  v_rule_exclude_offers boolean;
  v_line_cat_discount numeric(12, 2);
  v_dhaka_fee numeric(12, 2) := 70;
  v_sub_dhaka_fee numeric(12, 2) := 100;
  v_outside_fee numeric(12, 2) := 130;
  v_free_threshold numeric(12, 2) := 5000;
  v_cap_target numeric(12, 2);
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
        'categoryDiscountBDT', coalesce(v_existing_order.category_discount_bdt, 0),
        'promoDiscountBDT', coalesce(v_existing_order.promo_discount_bdt, 0),
        'discountCapApplied', coalesce(v_existing_order.discount_cap_applied, false),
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

  -- Load authoritative CMS delivery & discount settings before evaluating items
  select value into v_public_settings from public.site_settings where key = 'public' limit 1;
  v_cms := coalesce(v_public_settings -> 'cms', '{}'::jsonb);
  v_dhaka_fee := greatest(0, coalesce((v_cms ->> 'dhakaDeliveryFee')::numeric, 70));
  v_sub_dhaka_fee := greatest(0, coalesce((v_cms ->> 'subDhakaDeliveryFee')::numeric, 100));
  v_outside_fee := greatest(0, coalesce((v_cms ->> 'outsideDhakaDeliveryFee')::numeric, 130));
  v_free_threshold := greatest(0, coalesce((v_cms ->> 'freeShippingThreshold')::numeric, 5000));

  v_discount_settings := coalesce(v_cms -> 'discountSettings', '{}'::jsonb);
  v_discount_enabled := coalesce((v_discount_settings ->> 'enabled')::boolean, true);
  v_exempt_offer_items := coalesce(
    (v_discount_settings ->> 'exemptOfferItems')::boolean,
    coalesce((v_discount_settings ->> 'excludeOfferItems')::boolean, true)
  );
  v_max_total_discount := greatest(
    0,
    coalesce(nullif(trim(coalesce(v_discount_settings ->> 'maxTotalDiscountBDT', '')), '')::numeric, 0)
  );
  v_stacking_mode := lower(trim(coalesce(v_discount_settings ->> 'stackingMode', 'stack_all')));
  if v_stacking_mode in ('stack', 'stack_all', 'sequential', 'compound') then
    v_stacking_mode := 'stack_all';
  elsif v_stacking_mode in ('best_only', 'highest_only', 'best', 'max') then
    v_stacking_mode := 'best_only';
  elsif v_stacking_mode in ('promo_only', 'promo_overrides', 'promo_priority') then
    v_stacking_mode := 'promo_only';
  elsif v_stacking_mode in ('category_only', 'category_overrides', 'category_priority') then
    v_stacking_mode := 'category_only';
  else
    v_stacking_mode := 'stack_all';
  end if;

  v_cat_rules := coalesce(
    v_discount_settings -> 'categoryRules',
    v_discount_settings -> 'rules',
    v_discount_settings -> 'categoryDiscounts',
    '{}'::jsonb
  );

  for v_item in
    select elem
    from jsonb_array_elements(p_items) as elem
    order by coalesce(elem ->> 'productId', ''), coalesce(elem ->> 'variantId', '')
  loop
    v_product_id := trim(coalesce(v_item ->> 'productId', ''));
    v_variant_id := trim(coalesce(v_item ->> 'variantId', ''));
    v_promo_page_id := nullif(trim(coalesce(v_item ->> 'promoPageId', '')), '');
    v_req_color := nullif(trim(coalesce(v_item ->> 'color', '')), '');
    if v_req_color is not null and lower(v_req_color) in ('n/a', 'na', 'none') then
      v_req_color := null;
    end if;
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
    v_is_offer_item := coalesce(v_product_row.in_offer_page, false);
    if v_promo_page_id is not null then
      select offer_price_bdt into v_offer_price
      from public.promo_pages
      where id = v_promo_page_id and product_id = v_product_id and is_published = true
      limit 1;
      if found and v_offer_price > 0 then
        v_base_price := v_offer_price;
        v_is_offer_item := true;
      else
        -- Graceful fallback: stale/inactive promo page reverts to regular catalog price
        v_promo_page_id := null;
      end if;
    end if;

    v_price_delta := coalesce((v_variant_obj ->> 'priceDeltaBDT')::numeric, 0);
    v_unit_price := greatest(1, round(v_base_price + v_price_delta));
    v_line_total := v_unit_price * v_qty;
    v_subtotal_bdt := v_subtotal_bdt + v_line_total;

    -- Authoritative category/subcategory discount evaluation (exempts offers when configured)
    v_line_cat_discount := 0;
    if v_discount_enabled and not (v_exempt_offer_items and v_is_offer_item) then
      v_rule := null;
      if jsonb_typeof(v_cat_rules) = 'array' then
        if v_product_row.subcategory_id is not null then
          select r into v_rule
          from jsonb_array_elements(v_cat_rules) as r
          where coalesce(r ->> 'categoryId', r ->> 'category_id', r ->> 'id', '') = v_product_row.subcategory_id
          limit 1;
        end if;
        if v_rule is null then
          select r into v_rule
          from jsonb_array_elements(v_cat_rules) as r
          where coalesce(r ->> 'categoryId', r ->> 'category_id', r ->> 'id', '') = v_product_row.category_id
          limit 1;
        end if;
      elsif jsonb_typeof(v_cat_rules) = 'object' then
        if v_product_row.subcategory_id is not null and (v_cat_rules ? v_product_row.subcategory_id) then
          v_rule := v_cat_rules -> v_product_row.subcategory_id;
        elsif v_cat_rules ? v_product_row.category_id then
          v_rule := v_cat_rules -> v_product_row.category_id;
        end if;
      end if;

      if v_rule is not null then
        if jsonb_typeof(v_rule) = 'number' then
          v_rule_pct := least(90, greatest(0, (v_rule #>> '{}')::numeric));
          v_line_cat_discount := round((v_line_total * v_rule_pct) / 100.0);
        elsif jsonb_typeof(v_rule) = 'object' then
          v_rule_enabled := coalesce((v_rule ->> 'enabled')::boolean, coalesce((v_rule ->> 'isActive')::boolean, true));
          v_rule_exclude_offers := coalesce((v_rule ->> 'excludeOffers')::boolean, v_exempt_offer_items);
          if v_rule_enabled and not (v_rule_exclude_offers and v_is_offer_item) then
            v_rule_pct := least(
              90,
              greatest(
                0,
                coalesce(
                  nullif(v_rule ->> 'discountPercent', '')::numeric,
                  nullif(v_rule ->> 'percent', '')::numeric,
                  0
                )
              )
            );
            v_rule_flat := greatest(
              0,
              coalesce(
                nullif(v_rule ->> 'discountBDT', '')::numeric,
                nullif(v_rule ->> 'flatBDT', '')::numeric,
                0
              )
            );
            v_line_cat_discount := round((v_line_total * v_rule_pct) / 100.0) + (v_rule_flat * v_qty);
          end if;
        end if;
        v_line_cat_discount := least(v_line_total, greatest(0, v_line_cat_discount));
        v_raw_category_discount_bdt := v_raw_category_discount_bdt + v_line_cat_discount;
      end if;
    end if;

    v_variant_label := coalesce(nullif(v_variant_obj ->> 'labelEn', ''), nullif(v_variant_obj ->> 'labelBn', ''), 'Standard');
    v_variant_sku := coalesce(nullif(v_variant_obj ->> 'sku', ''), v_product_row.sku);
    v_variant_color := coalesce(v_req_color, nullif(trim(coalesce(v_variant_obj ->> 'color', '')), ''));
    if v_variant_color is not null and lower(v_variant_color) in ('n/a', 'na', 'none') then
      v_variant_color := null;
    end if;
    v_variant_color_bn := nullif(trim(coalesce(v_variant_obj ->> 'colorBn', '')), '');
    v_variant_color_hex := nullif(trim(coalesce(v_variant_obj ->> 'colorHex', '')), '');
    v_variant_size := nullif(trim(coalesce(v_variant_obj ->> 'size', '')), '');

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
          'categoryDiscountBDT', case when v_line_cat_discount > 0 then v_line_cat_discount else null end,
          'isOfferItem', case when v_is_offer_item then true else null end,
          'quantity', v_qty
        )
      )
    );
  end loop;

  -- Lock & validate promo code if supplied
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
    v_promo_found := true;
  end if;

  -- Apply 4-mode stackingMode cleanly
  v_category_discount_bdt := least(v_subtotal_bdt, greatest(0, v_raw_category_discount_bdt));
  if v_promo_found then
    if v_stacking_mode = 'stack_all' then
      -- Sequential compounding: apply promo after category discount
      v_raw_promo_discount_bdt := round((greatest(0, v_subtotal_bdt - v_category_discount_bdt) * v_promo_row.discount_percent) / 100.0);
    else
      v_raw_promo_discount_bdt := round((v_subtotal_bdt * v_promo_row.discount_percent) / 100.0);
    end if;
    if v_promo_row.max_discount_bdt is not null and v_promo_row.max_discount_bdt > 0 then
      v_raw_promo_discount_bdt := least(v_raw_promo_discount_bdt, v_promo_row.max_discount_bdt);
    end if;
    v_raw_promo_discount_bdt := least(v_subtotal_bdt, greatest(0, v_raw_promo_discount_bdt));
  end if;

  if v_stacking_mode = 'best_only' then
    if v_raw_promo_discount_bdt > v_category_discount_bdt then
      v_category_discount_bdt := 0;
      v_promo_discount_bdt := v_raw_promo_discount_bdt;
    else
      v_promo_discount_bdt := 0;
    end if;
  elsif v_stacking_mode = 'promo_only' then
    if v_promo_found and v_raw_promo_discount_bdt > 0 then
      v_category_discount_bdt := 0;
      v_promo_discount_bdt := v_raw_promo_discount_bdt;
    else
      v_promo_discount_bdt := 0;
    end if;
  elsif v_stacking_mode = 'category_only' then
    if v_category_discount_bdt > 0 then
      v_promo_discount_bdt := 0;
    else
      v_promo_discount_bdt := v_raw_promo_discount_bdt;
    end if;
  else
    -- stack_all (sequential compounding)
    v_promo_discount_bdt := least(greatest(0, v_subtotal_bdt - v_category_discount_bdt), v_raw_promo_discount_bdt);
  end if;

  v_discount_bdt := v_category_discount_bdt + v_promo_discount_bdt;

  -- Global maxTotalDiscountBDT cap
  if v_max_total_discount > 0 then
    v_cap_target := least(v_subtotal_bdt, v_max_total_discount);
    if v_discount_bdt > v_cap_target then
      v_discount_cap_applied := true;
      v_category_discount_bdt := least(v_category_discount_bdt, v_cap_target);
      v_promo_discount_bdt := least(v_promo_discount_bdt, greatest(0, v_cap_target - v_category_discount_bdt));
      v_discount_bdt := v_category_discount_bdt + v_promo_discount_bdt;
    end if;
  end if;

  if v_promo_found and v_promo_discount_bdt > 0 then
    update public.promo_codes set used_count = used_count + 1, updated_at = now() where id = v_promo_row.id;
  end if;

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
    address, city, shipping_zone, items, subtotal_bdt, category_discount_bdt, promo_discount_bdt,
    discount_cap_applied, discount_bdt, promo_code,
    delivery_fee_bdt, total_bdt, payment_method, payment_reference,
    payment_verification_status, idempotency_key, status, notes, created_at, updated_at
  ) values (
    p_order_id, p_order_number, v_invoice_number, p_customer_uid,
    trim(p_customer_name), trim(p_customer_phone), nullif(trim(coalesce(p_customer_email, '')), ''),
    trim(p_address), trim(p_city), p_shipping_zone, v_enriched_items,
    v_subtotal_bdt, v_category_discount_bdt, v_promo_discount_bdt,
    v_discount_cap_applied, v_discount_bdt, case when v_promo_discount_bdt > 0 then v_clean_promo else null end,
    v_delivery_fee_bdt, v_total_bdt,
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
    'categoryDiscountBDT', v_category_discount_bdt,
    'promoDiscountBDT', v_promo_discount_bdt,
    'discountCapApplied', v_discount_cap_applied,
    'discountBDT', v_discount_bdt,
    'promoCode', case when v_promo_discount_bdt > 0 then v_clean_promo else null end,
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

-- 5. Strict realized paid-and-delivered revenue in public.get_admin_order_analytics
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
    coalesce(sum(total_bdt) filter (
      where status = 'settled' or (status = 'delivered' and payment_verification_status = 'verified')
    ), 0),
    count(*) filter (where created_at >= v_today_start),
    count(*) filter (where created_at >= v_today_start and status = 'pending'),
    count(*) filter (where created_at >= v_today_start and status = 'confirmed'),
    count(*) filter (where settled_at >= v_today_start),
    count(*) filter (where returned_at >= v_today_start),
    coalesce(sum(total_bdt) filter (
      where created_at >= v_today_start
        and (status = 'settled' or (status = 'delivered' and payment_verification_status = 'verified'))
    ), 0),
    count(*) filter (where created_at >= v_month_start),
    count(*) filter (where created_at >= v_month_start and status = 'pending'),
    count(*) filter (where created_at >= v_month_start and status in ('delivered', 'settled')),
    count(*) filter (where settled_at >= v_month_start),
    count(*) filter (where returned_at >= v_month_start),
    coalesce(sum(total_bdt) filter (
      where created_at >= v_month_start
        and (status = 'settled' or (status = 'delivered' and payment_verification_status = 'verified'))
    ), 0),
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
    coalesce(sum(total_bdt) filter (
      where status = 'settled' or (status = 'delivered' and payment_verification_status = 'verified')
    ), 0),
    coalesce(sum(discount_bdt) filter (
      where status = 'settled' or (status = 'delivered' and payment_verification_status = 'verified')
    ), 0),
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
      and (status = 'settled' or (status = 'delivered' and payment_verification_status = 'verified'))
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
      and (o.status = 'settled' or (o.status = 'delivered' and o.payment_verification_status = 'verified'))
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

-- 6. Reload PostgREST schema cache
notify pgrst, 'reload schema';
