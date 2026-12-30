-- Sharing a site with named people (docs/plans/package-feedback.md, approved
-- 30 Dec 2026; staging dry run shown to the owner first).
--
-- Read
--   Admin    every site in the org (unchanged)
--   Analyst  sites they created + sites shared with them
--   Viewer   sites shared with them
-- Write
--   Admin    any site (unchanged)
--   Analyst  sites they created + sites shared with them as 'edit'
--   Viewer   nothing, whatever a share says
-- Sharing: Admins and the Analyst who created the site. Deleting: Admins only
-- (unchanged). created_by is already locked (sites_lock_columns).
--
-- sites.visibility stops deciding anything. Nothing is converted: sites that
-- were shared with the whole organisation start unshared (owner's decision).
-- The column stays, unread, so the app now live keeps working until the merge.
--
-- Child tables and stored files follow by themselves: their policies call
-- can_read_site / can_write_site, replaced below.

-- ---------------------------------------------------------------------------
-- 1. The table
-- ---------------------------------------------------------------------------

create table public.site_shares (
  id         uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  org_id     uuid not null,
  site_id    uuid not null,
  user_id    uuid not null,
  access     text not null check (access in ('view', 'edit')),
  shared_by  uuid default auth.uid(), -- No FK, as audit_log.user_id.
  unique (site_id, user_id),
  foreign key (site_id, org_id) references public.sites (id, org_id) on delete cascade,
  -- Removing someone from the organisation removes their shares.
  foreign key (org_id, user_id) references public.memberships (org_id, user_id) on delete cascade
);

create index site_shares_org_user_idx on public.site_shares (org_id, user_id);

comment on table public.site_shares is
  'Who a site is shared with, and whether they may edit it. Decides access through private.my_share. See docs/data-model.md.';
comment on column public.sites.visibility is
  'No longer used (30 Dec 2026): site_shares decides who sees a site.';

create trigger site_shares_updated_at
  before update on public.site_shares
  for each row execute function private.set_updated_at();

create trigger site_shares_lock_columns
  before update on public.site_shares
  for each row execute function private.lock_columns('org_id', 'site_id', 'user_id', 'shared_by', 'created_at');

-- Viewers can only be given view.
create function private.check_site_share()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.access = 'edit' and exists (
    select 1 from public.memberships m
    where m.org_id = new.org_id and m.user_id = new.user_id and m.role = 'viewer'
  ) then
    raise exception 'A Viewer can only be given view access' using errcode = '23514';
  end if;
  return new;
end;
$$;

create trigger site_shares_check
  before insert or update on public.site_shares
  for each row execute function private.check_site_share();

-- The usual audit trigger doesn't record a new row's values, and for access
-- the log must say who was given what.
create function private.audit_site_share()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.site_shares := case when tg_op = 'DELETE' then old else new end;
begin
  if tg_op = 'UPDATE' and new.access = old.access then
    return null;
  end if;
  -- Organisation is being deleted (cascade): nothing to attach the entry to.
  if not exists (select 1 from public.organisations o where o.id = v.org_id) then
    return null;
  end if;
  insert into public.audit_log (org_id, user_id, action, entity, entity_id, detail)
  values (v.org_id, (select auth.uid()),
          case tg_op when 'INSERT' then 'create' when 'UPDATE' then 'update' else 'delete' end,
          'site_shares', v.id,
          jsonb_build_object('site_id', v.site_id, 'shared_with', v.user_id, 'access', v.access)
            || case when tg_op = 'UPDATE' then jsonb_build_object('was', old.access) else '{}'::jsonb end);
  return null;
end;
$$;

create trigger site_shares_audit
  after insert or update or delete on public.site_shares
  for each row execute function private.audit_site_share();

revoke execute on function private.check_site_share(), private.audit_site_share()
  from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 2. Who may do what
-- ---------------------------------------------------------------------------

-- The caller's share of this site: 'view', 'edit' or null. Security definer so
-- the policies on sites and site_shares don't call each other in a loop.
create function private.my_share(p_site uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select sh.access
  from public.site_shares sh
  where sh.site_id = p_site
    and sh.user_id = (select auth.uid());
$$;

create or replace function private.can_read_site(p_site uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select case private.org_role(s.org_id)
             when 'admin'   then true
             when 'analyst' then coalesce(s.created_by = (select auth.uid()), false)
                                 or private.my_share(s.id) is not null
             when 'viewer'  then private.my_share(s.id) is not null
             else false
           end
    from public.sites s
    where s.id = p_site
  ), false);
$$;

create or replace function private.can_write_site(p_site uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select case private.org_role(s.org_id)
             when 'admin'   then true
             when 'analyst' then coalesce(s.created_by = (select auth.uid()), false)
                                 or coalesce(private.my_share(s.id) = 'edit', false)
             else false
           end
    from public.sites s
    where s.id = p_site
  ), false);
$$;

-- Admins, and the Analyst who created the site. Edit access isn't enough.
create function private.can_share_site(p_site uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select private.is_admin(s.org_id)
           or (private.can_author(s.org_id) and s.created_by = (select auth.uid()))
    from public.sites s
    where s.id = p_site
  ), false);
$$;

revoke execute on function private.my_share(uuid), private.can_share_site(uuid) from public, anon;
grant execute on function private.my_share(uuid), private.can_share_site(uuid) to authenticated, service_role;

-- created_by is tested in the policy itself: a new row isn't visible yet to a
-- function that looks it up, and New site reads back the row it adds.
drop policy sites_select on public.sites;
create policy sites_select on public.sites
  for select to authenticated
  using (
    case private.org_role(org_id)
      when 'admin'   then true
      when 'analyst' then created_by = (select auth.uid()) or private.my_share(id) is not null
      when 'viewer'  then private.my_share(id) is not null
      else false
    end
  );

drop policy sites_update on public.sites;
create policy sites_update on public.sites
  for update to authenticated
  using (
    private.is_admin(org_id)
    or (private.can_author(org_id)
        and (created_by = (select auth.uid()) or private.my_share(id) = 'edit'))
  )
  with check (
    private.is_admin(org_id)
    or (private.can_author(org_id)
        and (created_by = (select auth.uid()) or private.my_share(id) = 'edit'))
  );

-- ---------------------------------------------------------------------------
-- 3. The shares themselves
-- ---------------------------------------------------------------------------

alter table public.site_shares enable row level security;

-- Those who manage a site's shares see them all; anyone else only their own.
create policy site_shares_select on public.site_shares
  for select to authenticated
  using (
    (user_id = (select auth.uid()) and private.is_member(org_id))
    or private.can_share_site(site_id)
  );

create policy site_shares_insert on public.site_shares
  for insert to authenticated
  with check (private.can_share_site(site_id) and shared_by = (select auth.uid()));

create policy site_shares_update on public.site_shares
  for update to authenticated
  using (private.can_share_site(site_id))
  with check (private.can_share_site(site_id));

create policy site_shares_delete on public.site_shares
  for delete to authenticated
  using (private.can_share_site(site_id));

revoke all on public.site_shares from public, anon, authenticated, service_role;
grant select, insert, delete on public.site_shares to authenticated;
grant update (access) on public.site_shares to authenticated;
grant select, insert, update, delete on public.site_shares to service_role;
