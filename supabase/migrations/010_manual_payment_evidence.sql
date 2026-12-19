-- ============================================================================
-- Migration 010: Manual MFS Payment Evidence, Verification Audit & Private Bucket
-- Status: Staged forward-only migration (apply in Supabase SQL Editor or CLI)
-- Preserves all existing 001-009 tables, 16-arg place_order_atomic RPC, and
-- permanent DEF-03 fuglu aliases (fuglu-media remains public for catalog assets).
-- ============================================================================

-- 1. Extend public.orders with non-public evidence path and staff audit fields
alter table public.orders
  add column if not exists payment_proof_path text,
  add column if not exists payment_verified_by text,
  add column if not exists payment_verified_at timestamptz,
  add column if not exists payment_rejection_reason text;

-- Helpful partial index for admin payment verification queue & customer lookup
create index if not exists idx_orders_manual_verification_queue
  on public.orders (payment_verification_status, created_at desc)
  where payment_method in ('bkash', 'nagad', 'rocket');

create index if not exists idx_orders_payment_proof_present
  on public.orders (created_at desc)
  where payment_proof_path is not null;

-- 2. Private storage bucket for Manual MFS receipt screenshots (max 5 MB, images only)
do $$
begin
  if exists (
    select 1 from information_schema.tables
    where table_schema = 'storage' and table_name = 'buckets'
  ) then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values (
      'order-payment-proofs',
      'order-payment-proofs',
      false,
      5242880,
      array['image/jpeg', 'image/png', 'image/webp']
    )
    on conflict (id) do update
      set public = false,
          file_size_limit = 5242880,
          allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp'];
  end if;
end;
$$;

-- 3. Strict private Storage RLS policies (service_role + verified admins only)
do $$
begin
  if exists (
    select 1 from information_schema.tables
    where table_schema = 'storage' and table_name = 'objects'
  ) then
    drop policy if exists "order_payment_proofs_admin_read" on storage.objects;
    create policy "order_payment_proofs_admin_read"
      on storage.objects for select
      using (bucket_id = 'order-payment-proofs' and public.is_dp_admin());

    drop policy if exists "order_payment_proofs_admin_delete" on storage.objects;
    create policy "order_payment_proofs_admin_delete"
      on storage.objects for delete
      using (bucket_id = 'order-payment-proofs' and public.is_dp_admin());
  end if;
end;
$$;
