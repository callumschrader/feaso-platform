-- Package A1: only Admins delete sites; spend keeps the site's name.
--
-- 1. sites_delete: Admins only. private.is_admin() is false for an Admin whose
--    session hasn't passed 2FA (admin_requires_mfa), so this also needs aal2.
--    Analysts could delete their own sites before; they can't now. The child
--    tables' delete policies are unchanged: editing a site removes sales rows,
--    and none of them can delete a site. createSite's clean-up of a half-made
--    site now runs with the secret key (src/app/(app)/sites/new/actions.ts).
--
-- 2. api_usage.site_name: the site's name when the spend was recorded, set by
--    a trigger on insert (reserve_spend is the only writer), backfilled for
--    rows whose site still exists, and locked afterwards. Deleting the site
--    sets site_id to null as before; the name stays, so the usage report and
--    CSV can still show which site it was. Not read by any request hash.

-- ---------------------------------------------------------------------------
-- 1. Deleting sites: Admins only
-- ---------------------------------------------------------------------------

drop policy sites_delete on public.sites;

create policy sites_delete on public.sites
  for delete to authenticated
  using (private.is_admin(org_id));

-- ---------------------------------------------------------------------------
-- 2. api_usage.site_name
-- ---------------------------------------------------------------------------

alter table public.api_usage
  add column site_name text check (site_name is null or char_length(site_name) <= 500);

comment on column public.api_usage.site_name is
  'The site''s name when the spend was recorded (set on insert, locked). Kept after the site is deleted.';

create function private.api_usage_site_name()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.site_id is not null then
    select left(s.name, 500) into new.site_name
    from public.sites s
    where s.id = new.site_id;
  else
    new.site_name := null;
  end if;
  return new;
end;
$$;

revoke execute on function private.api_usage_site_name() from public, anon, authenticated;

create trigger api_usage_site_name
  before insert on public.api_usage
  for each row execute function private.api_usage_site_name();

-- Backfill rows whose site still exists (audited as updates, like any change).
update public.api_usage u
set site_name = left(s.name, 500)
from public.sites s
where s.id = u.site_id
  and u.site_name is null;

-- Lock it from now on, with the other fixed columns.
drop trigger api_usage_lock_columns on public.api_usage;

create trigger api_usage_lock_columns
  before update on public.api_usage
  for each row execute function private.lock_columns('org_id', 'kind', 'created_by', 'reserved_aud', 'created_at', 'site_name');
