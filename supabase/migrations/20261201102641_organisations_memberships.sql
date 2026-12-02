-- Phase 3a / 1: organisations, memberships, shared helpers.
-- Source of truth: docs/data-model.md.
--
-- Helper functions live in the `private` schema. It is not exposed through the
-- Data API, so these cannot be called as RPCs; RLS policies call them instead.

create schema if not exists private;
revoke all on schema private from public, anon;
grant usage on schema private to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Generic triggers
-- ---------------------------------------------------------------------------

-- Keeps updated_at current on every UPDATE.
create function private.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- Refuses an UPDATE that changes any of the columns named in the trigger
-- arguments, e.g. `execute function private.lock_columns('org_id','site_id')`.
-- Stops rows being moved between organisations, sites or owners.
create function private.lock_columns()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  col text;
begin
  foreach col in array tg_argv loop
    if (to_jsonb(new) -> col) is distinct from (to_jsonb(old) -> col) then
      raise exception '% cannot be changed on %', col, tg_table_name
        using errcode = '42501';
    end if;
  end loop;
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- organisations
-- ---------------------------------------------------------------------------

create table public.organisations (
  id                    uuid primary key default gen_random_uuid(),
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  name                  text not null,
  logo_path             text,
  defaults              jsonb not null default '{}'::jsonb,
  monthly_spend_cap_aud numeric not null default 100 check (monthly_spend_cap_aud >= 0)
);

create trigger organisations_updated_at
  before update on public.organisations
  for each row execute function private.set_updated_at();

-- ---------------------------------------------------------------------------
-- memberships
-- ---------------------------------------------------------------------------

create table public.memberships (
  id           uuid primary key default gen_random_uuid(),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  org_id       uuid not null references public.organisations (id) on delete cascade,
  user_id      uuid not null references auth.users (id) on delete cascade,
  role         text not null check (role in ('admin', 'analyst', 'viewer')),
  display_name text,
  unique (org_id, user_id)
);

create index memberships_user_id_idx on public.memberships (user_id);

create trigger memberships_updated_at
  before update on public.memberships
  for each row execute function private.set_updated_at();

create trigger memberships_lock_columns
  before update on public.memberships
  for each row execute function private.lock_columns('org_id', 'user_id');

-- An organisation must always keep at least one admin (approved addition 3c).
-- Skipped while the organisation itself is being deleted (cascade).
create function private.keep_one_admin()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.role <> 'admin' then
    return coalesce(new, old);
  end if;
  if tg_op = 'UPDATE' and new.role = 'admin' then
    return new;
  end if;
  if not exists (select 1 from public.organisations o where o.id = old.org_id) then
    return coalesce(new, old);
  end if;
  if not exists (
    select 1 from public.memberships m
    where m.org_id = old.org_id and m.role = 'admin' and m.id <> old.id
  ) then
    raise exception 'An organisation must keep at least one admin'
      using errcode = 'P0001';
  end if;
  return coalesce(new, old);
end;
$$;

create trigger memberships_keep_one_admin
  before update or delete on public.memberships
  for each row execute function private.keep_one_admin();

-- ---------------------------------------------------------------------------
-- Role helpers (used by RLS policies)
-- ---------------------------------------------------------------------------

-- The caller's role in an organisation, or null when not a member.
-- security definer so policies on memberships itself don't recurse.
create function private.org_role(p_org uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select m.role
  from public.memberships m
  where m.org_id = p_org
    and m.user_id = (select auth.uid());
$$;

create function private.is_member(p_org uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.org_role(p_org) is not null;
$$;

create function private.is_admin(p_org uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(private.org_role(p_org) = 'admin', false);
$$;

-- Admins and Analysts may create content; Viewers may not.
create function private.can_author(p_org uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(private.org_role(p_org) in ('admin', 'analyst'), false);
$$;
