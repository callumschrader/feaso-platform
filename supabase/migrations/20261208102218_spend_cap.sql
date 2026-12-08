-- Phase 5c-1: monthly spend cap on paid API calls (approved M5c-1, 8 Dec 2026).
--
-- Spend is kept in its own record, api_usage, not in research_runs:
--   * editors can update and delete research_runs (5a policies), and deleting
--     a site cascades to its runs, so a total taken from research_runs could be
--     lowered or wiped by a user;
--   * Analysts can read research_runs, and they must not see costs.
-- api_usage is written only through the functions below, which only the
-- secret key (service_role) may call, and read only by the org's Admins.
--
-- Flow (src/lib/spend/): before a paid call the server reserves a worst-case
-- estimate (reserve_spend), which refuses when the month's settled costs plus
-- open reservations plus this estimate would pass the cap. After the call the
-- reservation is replaced by the actual cost (settle_spend), or released if no
-- call was made (release_spend). A reservation that is never settled (crashed
-- function) keeps counting at its full amount. Months follow Sydney time.

-- ---------------------------------------------------------------------------
-- organisations: exchange rate and the cap's range
-- ---------------------------------------------------------------------------

-- A column, not a key in organisations.defaults: the engine request hash reads
-- defaults, so keeping the rate out of it keeps every stored result current.
alter table public.organisations
  add column usd_aud_rate numeric not null default 1.55
    constraint organisations_usd_aud_rate_range check (usd_aud_rate between 1.0 and 2.5);

-- Admins set the cap in whole dollars, A$0 to A$1,000 (existing value: 100).
alter table public.organisations
  add constraint organisations_spend_cap_range check (
    monthly_spend_cap_aud between 0 and 1000
    and monthly_spend_cap_aud = trunc(monthly_spend_cap_aud)
  );

comment on column public.organisations.usd_aud_rate is
  'A$ per US$, used to convert API costs (billed in US$) for the monthly cap. Each api_usage row keeps the rate it used.';

-- ---------------------------------------------------------------------------
-- api_usage: one row per paid call (research run or paste extraction)
-- ---------------------------------------------------------------------------

create table public.api_usage (
  id            uuid primary key default gen_random_uuid(),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  org_id        uuid not null references public.organisations (id) on delete cascade,
  -- Spend outlives the site and the run: deleting either keeps the row.
  site_id       uuid references public.sites (id) on delete set null,
  run_id        uuid references public.research_runs (id) on delete set null,
  created_by    uuid references auth.users (id) on delete set null,
  kind          text not null check (kind in ('research', 'paste_sales')),
  status        text not null default 'reserved'
                  check (status in ('reserved', 'settled', 'released')),
  reserved_aud  numeric not null check (reserved_aud > 0 and reserved_aud <= 1000),
  model         text,
  cost_usd      numeric check (cost_usd >= 0),
  usd_aud_rate  numeric check (usd_aud_rate between 1.0 and 2.5),
  cost_aud      numeric check (cost_aud >= 0),
  -- {inputTokens, outputTokens, cacheReadTokens, cacheWriteTokens, searches, fetches, models: [...]}
  usage         jsonb not null default '{}'::jsonb check (jsonb_typeof(usage) = 'object'),
  settled_at    timestamptz,
  constraint api_usage_settled_shape check (
    (status = 'settled') = (cost_aud is not null and cost_usd is not null and usd_aud_rate is not null and settled_at is not null)
  )
);

create index api_usage_org_created_idx on public.api_usage (org_id, created_at);
create index api_usage_run_id_idx on public.api_usage (run_id);

create trigger api_usage_updated_at
  before update on public.api_usage
  for each row execute function private.set_updated_at();

create trigger api_usage_lock_columns
  before update on public.api_usage
  for each row execute function private.lock_columns('org_id', 'kind', 'created_by', 'reserved_aud', 'created_at');

create trigger api_usage_audit
  after insert or update or delete on public.api_usage
  for each row execute function private.audit_row_change();

comment on table public.api_usage is
  'Paid API calls and their cost, for the monthly spend cap. Written only by reserve_spend / settle_spend / release_spend (secret key); read by Admins. See docs/data-model.md.';

alter table public.api_usage enable row level security;

create policy api_usage_select on public.api_usage
  for select to authenticated
  using (private.is_admin(org_id));

-- No insert/update/delete policies or grants: writes go through the functions.
revoke all on public.api_usage from public, anon, authenticated, service_role;
grant select on public.api_usage to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Month total (Sydney time): settled cost + open reservations
-- ---------------------------------------------------------------------------

create function private.month_spend_aud(p_org uuid, p_at timestamptz)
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
    and date_trunc('month', u.created_at at time zone 'Australia/Sydney')
      = date_trunc('month', p_at at time zone 'Australia/Sydney');
$$;

revoke execute on function private.month_spend_aud(uuid, timestamptz) from public, anon, authenticated;
grant execute on function private.month_spend_aud(uuid, timestamptz) to service_role;

-- ---------------------------------------------------------------------------
-- reserve_spend: lock the org, check the cap, record the reservation
-- ---------------------------------------------------------------------------

create function public.reserve_spend(
  p_org        uuid,
  p_site       uuid,
  p_run        uuid,
  p_user       uuid,
  p_kind       text,
  p_amount_aud numeric
)
returns table (usage_id uuid, ok boolean, spent_aud numeric, cap_aud numeric)
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_cap   numeric;
  v_spent numeric;
  v_id    uuid;
begin
  if p_kind is null or p_kind not in ('research', 'paste_sales') then
    raise exception 'reserve_spend: unknown kind' using errcode = '22023';
  end if;
  if p_amount_aud is null or p_amount_aud <= 0 or p_amount_aud > 1000 then
    raise exception 'reserve_spend: amount out of range' using errcode = '22023';
  end if;
  if not exists (select 1 from public.memberships m
                 where m.org_id = p_org and m.user_id = p_user and m.role in ('admin', 'analyst')) then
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

  -- One reservation at a time per organisation (also waits for a cap change).
  select o.monthly_spend_cap_aud into v_cap
  from public.organisations o
  where o.id = p_org
  for update;
  if not found then
    raise exception 'reserve_spend: organisation not found' using errcode = '22023';
  end if;

  v_spent := private.month_spend_aud(p_org, now());

  if v_spent + p_amount_aud > v_cap then
    return query select null::uuid, false, v_spent, v_cap;
    return;
  end if;

  insert into public.api_usage (org_id, site_id, run_id, created_by, kind, status, reserved_aud)
  values (p_org, p_site, p_run, p_user, p_kind, 'reserved', p_amount_aud)
  returning id into v_id;

  return query select v_id, true, v_spent + p_amount_aud, v_cap;
end;
$$;

-- ---------------------------------------------------------------------------
-- settle_spend: replace the reservation with the actual cost
-- ---------------------------------------------------------------------------

create function public.settle_spend(
  p_id       uuid,
  p_model    text,
  p_cost_usd numeric,
  p_rate     numeric,
  p_usage    jsonb
)
returns numeric
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_cost_aud numeric;
begin
  if p_cost_usd is null or p_cost_usd < 0 then
    raise exception 'settle_spend: cost out of range' using errcode = '22023';
  end if;
  if p_rate is null or p_rate < 1.0 or p_rate > 2.5 then
    raise exception 'settle_spend: rate out of range' using errcode = '22023';
  end if;
  v_cost_aud := round(p_cost_usd * p_rate, 4);

  update public.api_usage
     set status       = 'settled',
         model        = p_model,
         cost_usd     = p_cost_usd,
         usd_aud_rate = p_rate,
         cost_aud     = v_cost_aud,
         usage        = coalesce(p_usage, '{}'::jsonb),
         settled_at   = now()
   where id = p_id
     and status = 'reserved';
  if not found then
    raise exception 'settle_spend: no open reservation' using errcode = '22023';
  end if;
  return v_cost_aud;
end;
$$;

-- ---------------------------------------------------------------------------
-- release_spend: no paid call was made; the reservation stops counting
-- ---------------------------------------------------------------------------

create function public.release_spend(p_id uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  update public.api_usage
     set status = 'released'
   where id = p_id
     and status = 'reserved';
  if not found then
    raise exception 'release_spend: no open reservation' using errcode = '22023';
  end if;
end;
$$;

revoke execute on function
  public.reserve_spend(uuid, uuid, uuid, uuid, text, numeric),
  public.settle_spend(uuid, text, numeric, numeric, jsonb),
  public.release_spend(uuid)
  from public, anon, authenticated;
grant execute on function
  public.reserve_spend(uuid, uuid, uuid, uuid, text, numeric),
  public.settle_spend(uuid, text, numeric, numeric, jsonb),
  public.release_spend(uuid)
  to service_role;

-- ---------------------------------------------------------------------------
-- spend_band: what Analysts may know ('ok' | 'near' | 'used'), never a figure
-- ---------------------------------------------------------------------------

create function public.spend_band(p_org uuid)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_cap   numeric;
  v_spent numeric;
begin
  -- Admins (with 2FA) and Analysts only; Viewers and non-members get null.
  if not private.can_author(p_org) then
    return null;
  end if;
  select o.monthly_spend_cap_aud into v_cap from public.organisations o where o.id = p_org;
  v_spent := private.month_spend_aud(p_org, now());
  if v_spent >= v_cap then
    return 'used';
  elsif v_spent >= 0.8 * v_cap then
    return 'near';
  end if;
  return 'ok';
end;
$$;

revoke execute on function public.spend_band(uuid) from public, anon;
grant execute on function public.spend_band(uuid) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- api_spend: rebuilt on api_usage (was research_runs.cost_aud, all zero)
-- ---------------------------------------------------------------------------

drop view public.api_spend;

create view public.api_spend
with (security_invoker = true)
as
select
  u.org_id,
  date_trunc('month', u.created_at at time zone 'Australia/Sydney')::date as month,
  coalesce(sum(u.cost_aud) filter (where u.status = 'settled'), 0)      as cost_aud,
  coalesce(sum(u.reserved_aud) filter (where u.status = 'reserved'), 0) as reserved_aud,
  (count(*) filter (where u.status <> 'released'))::int                 as runs
from public.api_usage u
group by u.org_id, date_trunc('month', u.created_at at time zone 'Australia/Sydney');

revoke all on public.api_spend from public, anon, authenticated, service_role;
grant select on public.api_spend to authenticated, service_role;
