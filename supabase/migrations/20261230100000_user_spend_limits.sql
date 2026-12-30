-- A monthly spending limit per person for paid calls, inside the
-- organisation's cap (docs/plans/package-feedback.md §6-7, approved 30 Dec
-- 2026; staging dry run shown to the owner first).
--
--   Analysts   the organisation's default (A$20) unless they have their own
--   Admins     no limit unless one is set
--   Viewers    can't make paid calls
-- Rule (owner, option B): a call may start while the person's settled costs
-- plus open reservations this Sydney month are BELOW their limit, so the last
-- one can go over. The organisation's cap is unchanged and stays strict.
--
-- No engine request hash reads the new column (hashes read only `defaults`).

-- ---------------------------------------------------------------------------
-- 1. Where the limits live
-- ---------------------------------------------------------------------------

alter table public.organisations
  add column analyst_monthly_limit_aud numeric not null default 20
    constraint organisations_analyst_limit_range check (
      analyst_monthly_limit_aud between 0 and 1000
      and analyst_monthly_limit_aud = trunc(analyst_monthly_limit_aud)
    );

comment on column public.organisations.analyst_monthly_limit_aud is
  'Monthly limit on paid calls (A$) for each Analyst without their own row in user_spend_limits.';

-- Not on memberships: every member can read that table.
create table public.user_spend_limits (
  id                uuid primary key default gen_random_uuid(),
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  org_id            uuid not null,
  user_id           uuid not null,
  -- Null: no limit for this person. No row: the default for their role.
  monthly_limit_aud numeric check (
    monthly_limit_aud between 0 and 1000 and monthly_limit_aud = trunc(monthly_limit_aud)
  ),
  unique (org_id, user_id),
  foreign key (org_id, user_id) references public.memberships (org_id, user_id) on delete cascade
);

create trigger user_spend_limits_updated_at
  before update on public.user_spend_limits
  for each row execute function private.set_updated_at();

create trigger user_spend_limits_lock_columns
  before update on public.user_spend_limits
  for each row execute function private.lock_columns('org_id', 'user_id', 'created_at');

create trigger user_spend_limits_audit
  after insert or update or delete on public.user_spend_limits
  for each row execute function private.audit_row_change();

comment on table public.user_spend_limits is
  'A person''s own monthly limit on paid calls, where an Admin has set one. Admins only. Checked by reserve_spend. See docs/data-model.md.';

alter table public.user_spend_limits enable row level security;

create policy user_spend_limits_select on public.user_spend_limits
  for select to authenticated using (private.is_admin(org_id));
create policy user_spend_limits_insert on public.user_spend_limits
  for insert to authenticated with check (private.is_admin(org_id));
create policy user_spend_limits_update on public.user_spend_limits
  for update to authenticated using (private.is_admin(org_id)) with check (private.is_admin(org_id));
create policy user_spend_limits_delete on public.user_spend_limits
  for delete to authenticated using (private.is_admin(org_id));

revoke all on public.user_spend_limits from public, anon, authenticated, service_role;
grant select, insert, update, delete on public.user_spend_limits to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 2. One person's limit and month
-- ---------------------------------------------------------------------------

-- Null: no limit.
create function private.user_limit_aud(p_org uuid, p_user uuid)
returns numeric
language sql
stable
security definer
set search_path = ''
as $$
  select case
           when l.id is not null    then l.monthly_limit_aud
           when m.role = 'analyst'  then o.analyst_monthly_limit_aud
         end
  from public.memberships m
  join public.organisations o on o.id = m.org_id
  left join public.user_spend_limits l on l.org_id = m.org_id and l.user_id = m.user_id
  where m.org_id = p_org and m.user_id = p_user;
$$;

-- As month_spend_aud, for one person.
create function private.user_month_spend_aud(p_org uuid, p_user uuid, p_at timestamptz)
returns numeric
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(sum(case u.status when 'settled'  then u.cost_aud
                                    when 'reserved' then u.reserved_aud
                                    else 0 end), 0)
  from public.api_usage u
  where u.org_id = p_org
    and u.created_by = p_user
    and date_trunc('month', u.created_at at time zone 'Australia/Sydney')
      = date_trunc('month', p_at at time zone 'Australia/Sydney');
$$;

revoke execute on function private.user_limit_aud(uuid, uuid), private.user_month_spend_aud(uuid, uuid, timestamptz)
  from public, anon, authenticated;
grant execute on function private.user_limit_aud(uuid, uuid), private.user_month_spend_aud(uuid, uuid, timestamptz)
  to service_role;

-- 'ok' | 'near' (80%) | 'used' for the caller, never a figure. Null with no limit.
create function public.my_spend_band(p_org uuid)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_limit numeric;
  v_spent numeric;
begin
  if not private.can_author(p_org) then
    return null;
  end if;
  v_limit := private.user_limit_aud(p_org, (select auth.uid()));
  if v_limit is null then
    return null;
  end if;
  v_spent := private.user_month_spend_aud(p_org, (select auth.uid()), now());
  if v_spent >= v_limit then
    return 'used';
  elsif v_spent >= 0.8 * v_limit then
    return 'near';
  end if;
  return 'ok';
end;
$$;

revoke execute on function public.my_spend_band(uuid) from public, anon;
grant execute on function public.my_spend_band(uuid) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 3. reserve_spend: also checks the person's limit
-- ---------------------------------------------------------------------------

-- Dropped first because it returns three more columns. The live app reads only
-- the first four, so this is safe before the release. Everything else is as in
-- d5_council_drafts.
drop function public.reserve_spend(uuid, uuid, uuid, uuid, text, numeric);

create function public.reserve_spend(
  p_org        uuid,
  p_site       uuid,
  p_run        uuid,
  p_user       uuid,
  p_kind       text,
  p_amount_aud numeric
)
returns table (usage_id uuid, ok boolean, spent_aud numeric, cap_aud numeric,
               refused_by text, user_spent_aud numeric, user_limit_aud numeric)
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_cap        numeric;
  v_spent      numeric;
  v_user_limit numeric;
  v_user_spent numeric;
  v_id         uuid;
begin
  if p_kind is null or p_kind not in ('research', 'paste_sales', 'document', 'council') then
    raise exception 'reserve_spend: unknown kind' using errcode = '22023';
  end if;
  if p_kind = 'council' and (p_site is not null or p_run is not null) then
    raise exception 'reserve_spend: a council search or read has no site or run' using errcode = '22023';
  end if;
  if p_amount_aud is null or p_amount_aud <= 0 or p_amount_aud > 1000 then
    raise exception 'reserve_spend: amount out of range' using errcode = '22023';
  end if;
  if not exists (select 1 from public.memberships m
                 where m.org_id = p_org and m.user_id = p_user
                   and (m.role = 'admin' or (m.role = 'analyst' and p_kind <> 'council'))) then
    raise exception 'reserve_spend: user may not run paid calls in this organisation' using errcode = '42501';
  end if;
  if p_site is not null and not exists (select 1 from public.sites s where s.id = p_site and s.org_id = p_org) then
    raise exception 'reserve_spend: site not in organisation' using errcode = '22023';
  end if;
  if p_run is not null and not exists (select 1 from public.research_runs r
                                       where r.id = p_run and r.org_id = p_org
                                         and r.site_id is not distinct from coalesce(p_site, r.site_id)) then
    raise exception 'reserve_spend: run not in organisation' using errcode = '22023';
  end if;

  -- One reservation at a time per organisation (also waits for a cap change),
  -- so two calls by one person can't both be the last under their limit.
  select o.monthly_spend_cap_aud into v_cap
  from public.organisations o
  where o.id = p_org
  for update;
  if not found then
    raise exception 'reserve_spend: organisation not found' using errcode = '22023';
  end if;

  v_spent      := private.month_spend_aud(p_org, now());
  v_user_spent := private.user_month_spend_aud(p_org, p_user, now());
  v_user_limit := private.user_limit_aud(p_org, p_user);

  if v_user_spent >= v_user_limit then
    return query select null::uuid, false, v_spent, v_cap, 'user'::text, v_user_spent, v_user_limit;
    return;
  end if;
  if v_spent + p_amount_aud > v_cap then
    return query select null::uuid, false, v_spent, v_cap, 'organisation'::text, v_user_spent, v_user_limit;
    return;
  end if;

  insert into public.api_usage (org_id, site_id, run_id, created_by, kind, status, reserved_aud)
  values (p_org, p_site, p_run, p_user, p_kind, 'reserved', p_amount_aud)
  returning id into v_id;

  return query select v_id, true, v_spent + p_amount_aud, v_cap, null::text, v_user_spent + p_amount_aud, v_user_limit;
end;
$$;

revoke execute on function public.reserve_spend(uuid, uuid, uuid, uuid, text, numeric) from public, anon, authenticated;
grant execute on function public.reserve_spend(uuid, uuid, uuid, uuid, text, numeric) to service_role;
