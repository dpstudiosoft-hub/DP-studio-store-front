-- Migration: 20261220013000_create_system_logs.sql
-- Purpose: Create dedicated system_logs table for Super Admin observability (traffic, orders, comms, security, system events).
-- Security: RLS strictly limits SELECT access to authenticated super_admin accounts via public.is_dp_super_admin().
-- Backend Cloudflare Worker writes and aggregates using service_role.

create table if not exists public.system_logs (
  id bigserial primary key,
  category text not null check (category in ('traffic', 'orders', 'comms', 'security', 'system')),
  level text not null default 'info' check (level in ('info', 'warn', 'error')),
  direction text not null default 'internal' check (direction in ('in', 'out', 'internal')),
  event text not null,
  method text,
  path text,
  status_code integer,
  actor text,
  ip text,
  message text not null default '',
  meta jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_system_logs_created_at
  on public.system_logs (created_at desc);

create index if not exists idx_system_logs_category
  on public.system_logs (category);

create index if not exists idx_system_logs_level
  on public.system_logs (level);

alter table public.system_logs enable row level security;

drop policy if exists "Super admins can view system logs" on public.system_logs;
create policy "Super admins can view system logs"
  on public.system_logs
  for select
  to authenticated
  using (public.is_dp_super_admin());

revoke all on table public.system_logs from public, anon;
revoke insert, update, delete, truncate, references, trigger on table public.system_logs from authenticated;
grant select on table public.system_logs to authenticated;
grant all on table public.system_logs to service_role;
grant usage, select on sequence public.system_logs_id_seq to service_role;

notify pgrst, 'reload schema';
