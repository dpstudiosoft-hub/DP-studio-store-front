-- ============================================================================
-- DRAFT ONLY — Forward-Only Schema Readiness for Optional Manual Payment Proof
-- Do NOT apply without owner approval and verification of Storage bucket rules.
-- Keeps TrxID & payment proof screenshots strictly non-public (private bucket).
-- ============================================================================

-- 1. Optional non-public evidence path on orders (admin + order owner only)
alter table public.orders
  add column if not exists payment_proof_path text;

-- 2. Private storage bucket for manual bKash/Nagad/Rocket receipt screenshots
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
          file_size_limit = 5242880;
  end if;
end;
$$;

-- 3. Strict private Storage RLS (only Worker service_role or verified admins read/delete)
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
