-- ============================================================================
-- Migration 20261220100000: Client Access Control Redesign
-- Purpose (idempotent, forward-only, zero data loss):
--   1. public.client_access_control — email-keyed human-managed source of truth
--      (editable directly from Supabase Table Editor or SQL Editor even BEFORE
--      the user signs up).
--   2. public.admins — auth UID-keyed runtime fast-lookup table with strict
--      self-read RLS, direct client write blocks, and last-super_admin lockout
--      protection trigger.
--   3. Non-recursive SECURITY DEFINER role helpers: is_app_admin() and
--      is_app_super_admin(), with existing is_dp_admin(), is_dp_super_admin(),
--      and is_fuglu_admin() delegated directly to them.
--   4. Bi-directional sync triggers (client_access_control -> admins, and
--      auth.users -> admins safely wrapped so customer signup is never blocked).
--   5. public.sync_all_client_access() reconciliation RPC (jsonb).
--   6. public.v_admin_directory (security_invoker = true) diagnostic view.
--   7. Seed existing public.admins rows into public.client_access_control
--      (zero hardcoded emails).
--   8. Complete least-privilege schema/table/sequence/routine GRANTs +
--      ALTER DEFAULT PRIVILEGES for service_role + NOTIFY pgrst, 'reload schema'.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Human-managed source of truth: public.client_access_control (email-keyed)
-- ----------------------------------------------------------------------------
create table if not exists public.client_access_control (
  email text primary key
    check (email = lower(trim(email)) and email like '%@%.%'),
  role text not null
    check (role in ('super_admin', 'admin', 'manager')),
  is_active boolean not null default true,
  display_name text,
  notes text,
  updated_at timestamptz not null default now()
);

-- Normalize email/role casing & whitespace automatically on manual Table Editor edits
create or replace function public.normalize_client_access_control()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.email := lower(trim(coalesce(new.email, '')));
  new.role := lower(trim(coalesce(new.role, '')));
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists trg_normalize_client_access_control on public.client_access_control;
create trigger trg_normalize_client_access_control
  before insert or update on public.client_access_control
  for each row
  execute function public.normalize_client_access_control();

-- ----------------------------------------------------------------------------
-- 2. Runtime fast-lookup table: public.admins (auth UID-keyed)
-- ----------------------------------------------------------------------------
create table if not exists public.admins (
  uid uuid primary key references auth.users(id) on delete cascade,
  email text not null unique,
  role text not null default 'admin',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Ensure role CHECK constraint supports ('super_admin', 'admin', 'manager')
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
      and t.relname = 'admins'
      and c.contype = 'c'
      and pg_get_constraintdef(c.oid) ilike '%role%'
  loop
    execute format('alter table public.admins drop constraint if exists %I', v_con.conname);
  end loop;

  alter table public.admins
    add constraint admins_role_check
    check (role in ('super_admin', 'admin', 'manager'));
end;
$$;

-- Prevent deleting or demoting the very last remaining super_admin
create or replace function public.prevent_last_super_admin_removal()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_remaining integer;
begin
  if old.role = 'super_admin' then
    if tg_op = 'DELETE' then
      select count(*) into v_remaining
      from public.admins
      where role = 'super_admin'
        and uid <> old.uid;

      if v_remaining = 0 then
        raise exception 'Cannot delete the last remaining super_admin account (%). Promote another super_admin first.', old.email;
      end if;
      return old;
    end if;

    if tg_op = 'UPDATE' and new.role <> 'super_admin' then
      select count(*) into v_remaining
      from public.admins
      where role = 'super_admin'
        and uid <> old.uid;

      if v_remaining = 0 then
        raise exception 'Cannot demote the last remaining super_admin account (%). Promote another super_admin first.', old.email;
      end if;
    end if;
  end if;

  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_prevent_last_super_admin_removal on public.admins;
create trigger trg_prevent_last_super_admin_removal
  before update or delete on public.admins
  for each row
  execute function public.prevent_last_super_admin_removal();

-- ----------------------------------------------------------------------------
-- 3. Seed existing public.admins into public.client_access_control (no hardcoding)
-- ----------------------------------------------------------------------------
insert into public.client_access_control (email, role, is_active, notes, updated_at)
select
  lower(trim(a.email)),
  case
    when lower(trim(a.role)) in ('super_admin', 'admin', 'manager') then lower(trim(a.role))
    else 'admin'
  end,
  true,
  'Migrated from public.admins',
  coalesce(a.updated_at, now())
from public.admins a
where a.email is not null
  and trim(a.email) like '%@%.%'
on conflict (email) do nothing;

-- ----------------------------------------------------------------------------
-- 4. Non-recursive SECURITY DEFINER role helpers
-- ----------------------------------------------------------------------------
create or replace function public.is_app_admin()
returns boolean
language sql
stable
security definer
set search_path = public, auth
as $$
  select
    auth.uid() is not null
    and exists (
      select 1
      from public.admins a
      left join public.client_access_control c
        on c.email = lower(trim(a.email))
      where a.uid = auth.uid()
        and a.role in ('super_admin', 'admin', 'manager')
        and coalesce(c.is_active, true) = true
    );
$$;

create or replace function public.is_app_super_admin()
returns boolean
language sql
stable
security definer
set search_path = public, auth
as $$
  select
    auth.uid() is not null
    and exists (
      select 1
      from public.admins a
      left join public.client_access_control c
        on c.email = lower(trim(a.email))
      where a.uid = auth.uid()
        and a.role = 'super_admin'
        and coalesce(c.is_active, true) = true
    );
$$;

-- Keep legacy repository helper names synchronized with zero duplication
create or replace function public.is_dp_admin()
returns boolean
language sql
stable
security definer
set search_path = public, auth
as $$
  select public.is_app_admin();
$$;

create or replace function public.is_dp_super_admin()
returns boolean
language sql
stable
security definer
set search_path = public, auth
as $$
  select public.is_app_super_admin();
$$;

create or replace function public.is_fuglu_admin()
returns boolean
language sql
stable
security definer
set search_path = public, auth
as $$
  select public.is_app_admin();
$$;

-- ----------------------------------------------------------------------------
-- 5. RLS policies (non-recursive) on client_access_control & admins
-- ----------------------------------------------------------------------------
alter table public.client_access_control enable row level security;

drop policy if exists "client_access_control_super_admin_all" on public.client_access_control;
create policy "client_access_control_super_admin_all"
  on public.client_access_control
  for all
  to authenticated
  using (public.is_app_super_admin())
  with check (public.is_app_super_admin());

alter table public.admins enable row level security;

drop policy if exists "admins_select" on public.admins;
create policy "admins_select"
  on public.admins
  for select
  to authenticated
  using (auth.uid() = uid or public.is_app_admin());

drop policy if exists "admins_write" on public.admins;
drop policy if exists "admins_insert_block" on public.admins;
drop policy if exists "admins_update_block" on public.admins;
drop policy if exists "admins_delete_block" on public.admins;

create policy "admins_insert_block"
  on public.admins
  for insert
  with check (false);

create policy "admins_update_block"
  on public.admins
  for update
  using (false)
  with check (false);

create policy "admins_delete_block"
  on public.admins
  for delete
  using (false);

-- ----------------------------------------------------------------------------
-- 6. Automatic bi-directional sync triggers
-- ----------------------------------------------------------------------------

-- 6a. Control -> Runtime (client_access_control -> public.admins)
create or replace function public.sync_client_access_to_admins()
returns trigger
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_email text;
  v_auth_uid uuid;
begin
  if tg_op = 'DELETE' then
    delete from public.admins where lower(trim(email)) = lower(trim(old.email));
    return old;
  end if;

  if tg_op = 'UPDATE' and lower(trim(old.email)) <> lower(trim(new.email)) then
    delete from public.admins where lower(trim(email)) = lower(trim(old.email));
  end if;

  v_email := lower(trim(new.email));

  if coalesce(new.is_active, false) = false then
    delete from public.admins where lower(trim(email)) = v_email;
    return new;
  end if;

  -- Prefer a confirmed Auth user if duplicates exist
  select u.id
    into v_auth_uid
    from auth.users u
   where lower(trim(u.email)) = v_email
   order by (u.email_confirmed_at is not null) desc, u.created_at desc
   limit 1;

  if v_auth_uid is not null then
    -- Clear stale row with same email under a different uid before upserting
    delete from public.admins
     where lower(trim(email)) = v_email
       and uid <> v_auth_uid;

    insert into public.admins (uid, email, role, created_at, updated_at)
    values (v_auth_uid, v_email, new.role, now(), now())
    on conflict (uid) do update
      set email = excluded.email,
          role = excluded.role,
          updated_at = now();
  end if;

  return new;
end;
$$;

drop trigger if exists trg_sync_client_access_to_admins on public.client_access_control;
create trigger trg_sync_client_access_to_admins
  after insert or update or delete on public.client_access_control
  for each row
  execute function public.sync_client_access_to_admins();

-- 6b. Auth Signup / Confirm -> Runtime (auth.users -> public.admins)
-- Wrapped in an exception handler so it can never block normal customer signup.
create or replace function public.sync_auth_user_to_admins()
returns trigger
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_email text;
  v_role text;
begin
  v_email := lower(trim(coalesce(new.email, '')));
  if v_email = '' then
    return new;
  end if;

  select c.role
    into v_role
    from public.client_access_control c
   where c.email = v_email
     and c.is_active = true
   limit 1;

  if found and v_role in ('super_admin', 'admin', 'manager') then
    delete from public.admins
     where lower(trim(email)) = v_email
       and uid <> new.id;

    insert into public.admins (uid, email, role, created_at, updated_at)
    values (new.id, v_email, v_role, now(), now())
    on conflict (uid) do update
      set email = excluded.email,
          role = excluded.role,
          updated_at = now();
  end if;

  return new;
exception
  when others then
    raise warning 'sync_auth_user_to_admins skipped for uid=%: %', new.id, sqlerrm;
    return new;
end;
$$;

do $$
begin
  execute 'drop trigger if exists trg_sync_auth_user_to_admins on auth.users';
  execute 'create trigger trg_sync_auth_user_to_admins after insert or update of email, email_confirmed_at on auth.users for each row execute function public.sync_auth_user_to_admins()';
exception
  when insufficient_privilege then
    raise notice 'Skipped auth.users trigger (insufficient privilege). Call SELECT public.sync_all_client_access(); after new admin signups.';
  when others then
    raise notice 'Skipped auth.users trigger (%). Call SELECT public.sync_all_client_access(); after new admin signups.', sqlerrm;
end;
$$;

-- ----------------------------------------------------------------------------
-- 7. Resync RPC: public.sync_all_client_access() -> jsonb
-- ----------------------------------------------------------------------------
create or replace function public.sync_all_client_access()
returns jsonb
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_synced integer := 0;
  v_removed integer := 0;
  v_row record;
  v_auth_uid uuid;
begin
  if auth.role() = 'anon' then
    raise exception 'Authentication required.';
  end if;

  if auth.uid() is not null and not public.is_app_super_admin() then
    raise exception 'Only a verified super_admin or service_role can call sync_all_client_access().';
  end if;

  -- Remove runtime admins whose email is missing or disabled in client_access_control
  with deleted as (
    delete from public.admins a
    where not exists (
      select 1
      from public.client_access_control c
      where c.email = lower(trim(a.email))
        and c.is_active = true
    )
    returning a.uid
  )
  select count(*) into v_removed from deleted;

  -- Upsert every active control row linked to an existing auth.users row
  for v_row in
    select email, role
    from public.client_access_control
    where is_active = true
    order by email asc
  loop
    select u.id
      into v_auth_uid
      from auth.users u
     where lower(trim(u.email)) = v_row.email
     order by (u.email_confirmed_at is not null) desc, u.created_at desc
     limit 1;

    if v_auth_uid is not null then
      delete from public.admins
       where lower(trim(email)) = v_row.email
         and uid <> v_auth_uid;

      insert into public.admins (uid, email, role, created_at, updated_at)
      values (v_auth_uid, v_row.email, v_row.role, now(), now())
      on conflict (uid) do update
        set email = excluded.email,
            role = excluded.role,
            updated_at = now();

      v_synced := v_synced + 1;
    end if;
  end loop;

  return jsonb_build_object(
    'ok', true,
    'synced', v_synced,
    'removed', v_removed
  );
end;
$$;

-- Keep manage_admin_account synced with public.client_access_control and allow 'manager'
create or replace function public.manage_admin_account(
  p_target_uid uuid,
  p_target_email text,
  p_role text,
  p_action text
)
returns void
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_caller_uid uuid := auth.uid();
  v_auth_email text;
  v_clean_email text := lower(trim(coalesce(p_target_email, '')));
  v_clean_role text := lower(trim(coalesce(p_role, '')));
begin
  if v_caller_uid is null then
    raise exception 'Authentication required.';
  end if;

  if not public.is_app_super_admin() then
    raise exception 'Only a verified super_admin can manage administrator accounts.';
  end if;

  if p_action not in ('upsert', 'delete') then
    raise exception 'Invalid admin management action: %.', coalesce(p_action, 'null');
  end if;

  if p_target_uid is not null then
    select lower(trim(u.email)) into v_auth_email
    from auth.users u
    where u.id = p_target_uid;
  end if;

  if v_clean_email = '' then
    v_clean_email := coalesce(v_auth_email, '');
  end if;

  if p_action = 'delete' then
    if p_target_uid is not null and p_target_uid = v_caller_uid then
      raise exception 'You cannot revoke your own administrator account.';
    end if;

    if v_clean_email <> '' then
      delete from public.client_access_control where email = v_clean_email;
    end if;

    if p_target_uid is not null then
      delete from public.admins where uid = p_target_uid;
    end if;
    return;
  end if;

  if v_clean_role not in ('super_admin', 'admin', 'manager') then
    raise exception 'Invalid role: %. Allowed roles are super_admin, admin, and manager.', coalesce(p_role, 'null');
  end if;

  if v_clean_email = '' or v_clean_email not like '%@%.%' then
    raise exception 'A valid target administrator email is required.';
  end if;

  -- Upserting into client_access_control automatically syncs public.admins via trigger
  -- whenever the user already exists in auth.users.
  insert into public.client_access_control (email, role, is_active, updated_at)
  values (v_clean_email, v_clean_role, true, now())
  on conflict (email) do update
    set role = excluded.role,
        is_active = true,
        updated_at = now();
end;
$$;

-- ----------------------------------------------------------------------------
-- 8. Live Diagnostic View: public.v_admin_directory (security_invoker = true)
-- ----------------------------------------------------------------------------
create or replace view public.v_admin_directory
with (security_invoker = true) as
select
  coalesce(c.email, lower(trim(a.email))) as email,
  c.role as configured_role,
  coalesce(c.is_active, false) as is_active,
  a.uid as admin_uid,
  a.role as active_role,
  (a.uid is not null) as is_linked_to_auth,
  c.display_name,
  c.notes,
  coalesce(c.updated_at, a.updated_at) as updated_at
from public.client_access_control c
full outer join public.admins a
  on lower(trim(a.email)) = c.email;

-- ----------------------------------------------------------------------------
-- 9. Complete Least-Privilege SQL GRANTs + Default Privileges + Schema Reload
-- ----------------------------------------------------------------------------
grant usage on schema public to anon, authenticated, service_role;
grant usage, select on all sequences in schema public to anon, authenticated, service_role;
grant update on all sequences in schema public to service_role;

alter default privileges in schema public
  grant select, insert, update, delete on tables to service_role;
alter default privileges in schema public
  grant usage, select, update on sequences to service_role;
alter default privileges in schema public
  grant execute on routines to service_role;

do $$
declare
  v_tbl record;
  v_public_read_tables text[] := array[
    'categories',
    'products',
    'product_stock',
    'promo_pages',
    'site_settings'
  ];
begin
  for v_tbl in
    select tablename
    from pg_tables
    where schemaname = 'public'
  loop
    execute format('alter table public.%I enable row level security', v_tbl.tablename);
    execute format('grant select, insert, update, delete on table public.%I to service_role', v_tbl.tablename);

    if v_tbl.tablename = 'app_schema_migrations' then
      execute format('revoke all on table public.%I from public, anon, authenticated', v_tbl.tablename);
    elsif v_tbl.tablename = 'admins' then
      execute format('revoke all on table public.%I from public, anon', v_tbl.tablename);
      execute format('revoke insert, update, delete, truncate on table public.%I from authenticated', v_tbl.tablename);
      execute format('grant select on table public.%I to authenticated', v_tbl.tablename);
    elsif v_tbl.tablename = 'client_access_control' then
      execute format('revoke all on table public.%I from public, anon', v_tbl.tablename);
      execute format('grant select, insert, update, delete on table public.%I to authenticated', v_tbl.tablename);
    elsif v_tbl.tablename = 'system_logs' then
      execute format('revoke all on table public.%I from public, anon', v_tbl.tablename);
      execute format('revoke insert, update, delete, truncate on table public.%I from authenticated', v_tbl.tablename);
      execute format('grant select on table public.%I to authenticated', v_tbl.tablename);
    elsif v_tbl.tablename = any(v_public_read_tables) then
      execute format('revoke all on table public.%I from public, anon', v_tbl.tablename);
      execute format('grant select on table public.%I to anon', v_tbl.tablename);
      execute format('grant select, insert, update, delete on table public.%I to authenticated', v_tbl.tablename);
    else
      execute format('revoke all on table public.%I from public, anon', v_tbl.tablename);
      execute format('grant select, insert, update, delete on table public.%I to authenticated', v_tbl.tablename);
    end if;
  end loop;
end;
$$;

-- Diagnostic view grants (RLS enforced via security_invoker = true)
revoke all on public.v_admin_directory from public, anon;
grant select on public.v_admin_directory to authenticated, service_role;

-- Routine EXECUTE grants
-- Boolean RLS helpers must be callable by anon because storefront SELECT policies evaluate them;
-- all helpers return FALSE immediately when auth.uid() IS NULL.
revoke all on function public.is_app_admin() from public;
revoke all on function public.is_app_super_admin() from public;
revoke all on function public.is_dp_admin() from public;
revoke all on function public.is_dp_super_admin() from public;
revoke all on function public.is_fuglu_admin() from public;
grant execute on function public.is_app_admin() to anon, authenticated, service_role;
grant execute on function public.is_app_super_admin() to anon, authenticated, service_role;
grant execute on function public.is_dp_admin() to anon, authenticated, service_role;
grant execute on function public.is_dp_super_admin() to anon, authenticated, service_role;
grant execute on function public.is_fuglu_admin() to anon, authenticated, service_role;

revoke all on function public.sync_all_client_access() from public, anon;
grant execute on function public.sync_all_client_access() to authenticated, service_role;

revoke all on function public.manage_admin_account(uuid, text, text, text) from public, anon;
grant execute on function public.manage_admin_account(uuid, text, text, text) to authenticated, service_role;

-- Refresh PostgREST schema cache immediately
notify pgrst, 'reload schema';
