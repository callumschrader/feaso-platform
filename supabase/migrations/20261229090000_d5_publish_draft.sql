-- Package D5d: publishing a council draft (staging dry run shown to the owner
-- first). Three small parts; no existing row is touched, so no request hash,
-- stored result or list value moves.

-- 1. sites.facts gains contributionsArea: which of the council's contributions
--    plans a person says the site is under, after checking the plan's map.
--    Viewers can read it: a plan's name and a source, never a quote.
alter table public.sites
  drop constraint sites_facts_shape,
  add constraint sites_facts_shape check (
    jsonb_typeof(facts) = 'object'
    and facts - array['localProvisions', 'lotSizeMap', 'frontages', 'siteType', 'widthAtBuildingLine', 'lmr', 'siteArea', 'frontage', 'certificate', 'title', 'streetLots', 'proposedLots', 'flood', 'services', 'contributionsArea'] = '{}'::jsonb
  );

comment on column public.sites.facts is
  'Site facts from the planning lookup, documents and the user: {localProvisions, lotSizeMap, frontages, siteType, widthAtBuildingLine, lmr, siteArea, frontage, certificate, title, streetLots, proposedLots, flood, services, contributionsArea}, each {value, source, sourceUrl, authority, accepted, runId, at, by}. Viewers can read it: never a quote from a document. See docs/data-model.md.';

-- 2. A published draft is the record of its version: no one can change or delete it.
drop policy council_drafts_update on public.council_drafts;
create policy council_drafts_update on public.council_drafts
  for update to authenticated
  using (private.is_admin(org_id) and status = 'open')
  with check (private.is_admin(org_id));

drop policy council_drafts_delete on public.council_drafts;
create policy council_drafts_delete on public.council_drafts
  for delete to authenticated
  using (private.is_admin(org_id) and status = 'open');

-- 3. Publishing adds the version and closes the draft together, or does
--    neither. It runs as the caller, so the policies above and those on
--    rule_pack_versions still decide: Admins with 2FA, in their own
--    organisation. The app checks the pack itself first.
create function public.publish_council_draft(
  p_draft      uuid,
  p_updated_at timestamptz,
  p_pack_id    text,
  p_version    integer,
  p_starts_on  date,
  p_pack       jsonb,
  p_evidence   jsonb,
  p_note       text
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_org uuid;
  v_id  uuid;
begin
  if p_pack is null then
    raise exception 'A draft needs a pack to publish' using errcode = '22023';
  end if;
  if p_starts_on < (now() at time zone 'Australia/Sydney')::date then
    raise exception 'The start date has passed' using errcode = '22023';
  end if;

  -- Only the draft exactly as it was previewed.
  update public.council_drafts d
     set status = 'published', published_version = p_version
   where d.id = p_draft and d.status = 'open' and d.updated_at = p_updated_at
  returning d.org_id into v_org;
  if v_org is null then
    raise exception 'This draft has changed or is already published' using errcode = '40001';
  end if;

  insert into public.rule_pack_versions (org_id, published_by, pack_id, version, starts_on, pack, evidence, note)
  values (v_org, (select auth.uid()), p_pack_id, p_version, p_starts_on, p_pack, p_evidence, p_note)
  returning id into v_id;
  return v_id;
end;
$$;

revoke execute on function public.publish_council_draft(uuid, timestamptz, text, integer, date, jsonb, jsonb, text) from public, anon;
grant execute on function public.publish_council_draft(uuid, timestamptz, text, integer, date, jsonb, jsonb, text) to authenticated;

comment on function public.publish_council_draft(uuid, timestamptz, text, integer, date, jsonb, jsonb, text) is
  'Publishes a council draft as a new rule pack version (Package D5d). Runs as the caller. See docs/data-model.md.';
