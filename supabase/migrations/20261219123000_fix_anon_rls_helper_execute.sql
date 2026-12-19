-- ============================================================================
-- Migration 20261219123000: Fix anon EXECUTE on RLS helper functions
-- Purpose (forward-only, least-privilege):
--   1. Public storefront RLS policies on categories, products, product_stock,
--      promo_pages, and site_settings evaluate public.is_dp_admin().
--      Without EXECUTE for anon, anonymous storefront queries fail with
--      "permission denied for function is_dp_admin".
--   2. All three helpers are STABLE SECURITY DEFINER boolean checks that
--      short-circuit to FALSE when auth.uid() IS NULL, so granting EXECUTE
--      to anon exposes zero rows and zero privileges.
--   3. Explicitly ensure SELECT only on the 5 RLS-protected public storefront
--      read tables (no blanket grants on private/admin tables).
-- ============================================================================

grant usage on schema public to anon, authenticated, service_role;

grant execute on function public.is_dp_admin() to anon, authenticated, service_role;
grant execute on function public.is_dp_super_admin() to anon, authenticated, service_role;
grant execute on function public.is_fuglu_admin() to anon, authenticated, service_role;

grant select on table
  public.categories,
  public.products,
  public.product_stock,
  public.promo_pages,
  public.site_settings
to anon;
