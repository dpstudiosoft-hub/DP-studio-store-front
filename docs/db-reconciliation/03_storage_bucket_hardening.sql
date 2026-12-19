-- ============================================================================
-- Ready-to-Run Owner SQL: Supabase Storage Bucket MIME & Size Hardening
-- Project: tyeebvrgypbjcuivyezz (DP Fashion)
-- Enforces 5 MB max file size and strict image/jpeg, image/png, image/webp
-- MIME restrictions on both product media (fuglu-media) and private payment
-- receipt proofs (order-payment-proofs). Safe and idempotent to re-run.
-- ============================================================================

-- 1. Harden public catalog media bucket (preserves DEF-03 bucket ID 'fuglu-media')
update storage.buckets
set
  public = true,
  file_size_limit = 5242880,
  allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp']
where id = 'fuglu-media';

-- 2. Harden private payment proof bucket (if already created by Migration 010)
update storage.buckets
set
  public = false,
  file_size_limit = 5242880,
  allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp']
where id = 'order-payment-proofs';

-- 3. Verify updated bucket configuration
select id, name, public, file_size_limit, allowed_mime_types
from storage.buckets
where id in ('fuglu-media', 'order-payment-proofs')
order by id;
