-- ============================================================================
-- Migration 012: Admin Access Verification & RLS Policy Definition Hardening
-- Purpose (forward-only, non-destructive):
--   1. Ensure least-privilege grants on public.admins (authenticated SELECT
--      only, governed by RLS; service_role full access for Worker RBAC).
--   2. Re-assert public.is_dp_admin() strictly checks role in
--      ('super_admin', 'admin') and public.is_dp_super_admin() checks
--      role = 'super_admin' (corrects legacy Migration 001 definition where
--      is_dp_admin() did not filter by role).
--   3. Verify actual pg_policies.qual expression of "admins_select" rather
--      than assuming existence implies correctness; replace ONLY if missing
--      or misconfigured.
--   4. Re-assert direct client INSERT/UPDATE/DELETE blocks on public.admins.
--
-- SAFETY GUARANTEES:
--   - ZERO DELETE, TRUNCATE, DROP TABLE, or automatic admin bootstrap.
--   - Does NOT disable RLS or grant admin access to all authenticated users.
--   - Preserves all existing public.admins rows and DEF-03 fuglu aliases.
-- ============================================================================

-- 1. Least-privilege schema/table grants for RBAC verification
grant usage on schema public to authenticated, service_role;
revoke insert, update, delete, truncate on table public.admins from anon, authenticated;
revoke select on table public.admins from anon;
grant select on table public.admins to authenticated;
grant select, insert, update, delete on table public.admins to service_role;

-- 2. Authoritative role-checked helper functions
create or replace function public.is_dp_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select
    auth.uid() is not null
    and exists (
      select 1
      from public.admins a
      where a.uid = auth.uid()
        and a.role in ('super_admin', 'admin')
    );
$$;

create or replace function public.is_dp_super_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select
    auth.uid() is not null
    and exists (
      select 1
      from public.admins a
      where a.uid = auth.uid()
        and a.role = 'super_admin'
    );
$$;

create or replace function public.is_fuglu_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.is_dp_admin();
$$;

revoke all on function public.is_dp_admin() from public;
revoke all on function public.is_dp_super_admin() from public;
revoke all on function public.is_fuglu_admin() from public;
grant execute on function public.is_dp_admin() to authenticated, service_role;
grant execute on function public.is_dp_super_admin() to authenticated, service_role;
grant execute on function public.is_fuglu_admin() to authenticated, service_role;

-- 3. Verify RLS enabled and inspect actual policy expressions (not mere existence)
alter table public.admins enable row level security;

do $$
declare
  v_select_qual text;
  v_ins_check text;
  v_upd_qual text;
  v_upd_check text;
  v_del_qual text;
begin
  select lower(coalesce(qual, ''))
    into v_select_qual
    from pg_policies
   where schemaname = 'public'
     and tablename = 'admins'
     and policyname = 'admins_select';

  if v_select_qual is null
     or v_select_qual not like '%auth.uid() = uid%'
     or v_select_qual not like '%is_dp_admin()%' then
    drop policy if exists "admins_select" on public.admins;
    create policy "admins_select" on public.admins
      for select
      using (auth.uid() = uid or public.is_dp_admin());
  end if;

  select lower(coalesce(with_check, ''))
    into v_ins_check
    from pg_policies
   where schemaname = 'public'
     and tablename = 'admins'
     and policyname = 'admins_insert_block';

  if v_ins_check is null or v_ins_check <> 'false' then
    drop policy if exists "admins_insert_block" on public.admins;
    create policy "admins_insert_block" on public.admins
      for insert
      with check (false);
  end if;

  select lower(coalesce(qual, '')), lower(coalesce(with_check, ''))
    into v_upd_qual, v_upd_check
    from pg_policies
   where schemaname = 'public'
     and tablename = 'admins'
     and policyname = 'admins_update_block';

  if v_upd_qual is null or v_upd_qual <> 'false' or v_upd_check <> 'false' then
    drop policy if exists "admins_update_block" on public.admins;
    create policy "admins_update_block" on public.admins
      for update
      using (false) with check (false);
  end if;

  select lower(coalesce(qual, ''))
    into v_del_qual
    from pg_policies
   where schemaname = 'public'
     and tablename = 'admins'
     and policyname = 'admins_delete_block';

  if v_del_qual is null or v_del_qual <> 'false' then
    drop policy if exists "admins_delete_block" on public.admins;
    create policy "admins_delete_block" on public.admins
      for delete
      using (false);
  end if;
end;
$$;
