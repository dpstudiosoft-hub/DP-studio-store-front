-- ============================================================================
-- Migration 20261219143000: Grant public table/sequence/routine privileges
-- Purpose (forward-only, preserves strict RLS isolation):
--   1. Live Supabase reported HTTP 403 (SQLSTATE 42501: permission denied for
--      table orders, customers, support_tickets, products) when Cloudflare
--      Workers queried PostgREST using the service_role key because only
--      public.admins received explicit service_role table grants in 012.
--   2. Grant schema public usage and DML privileges on all public tables,
--      sequences, and routines to service_role, plus ALTER DEFAULT PRIVILEGES
--      in schema public for future migrations.
--   3. Explicitly grant RLS-governed DML privileges on the 15 non-admin
--      application tables in schema public to authenticated (leaving
--      public.admins at SELECT-only for authenticated per Migration 012).
--   4. Does NOT touch storage.* (managed by supabase_storage_admin) and does
--      NOT relax or modify any RLS policy.
-- ============================================================================

grant usage on schema public to service_role;

grant select, insert, update, delete on all tables in schema public to service_role;
grant usage, select, update on all sequences in schema public to service_role;
grant execute on all functions in schema public to service_role;

alter default privileges in schema public
  grant select, insert, update, delete on tables to service_role;
alter default privileges in schema public
  grant usage, select, update on sequences to service_role;
alter default privileges in schema public
  grant execute on routines to service_role;

grant usage on schema public to authenticated;

grant select, insert, update, delete on table
  public.categories,
  public.products,
  public.product_stock,
  public.promo_pages,
  public.promo_codes,
  public.customers,
  public.wishlists,
  public.orders,
  public.order_tracking,
  public.support_tickets,
  public.site_settings,
  public.site_analytics_events,
  public.payment_transactions,
  public.email_logs,
  public.media_assets
to authenticated;
