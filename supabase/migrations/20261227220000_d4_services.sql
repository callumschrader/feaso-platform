-- Package D4 (feedback round 1): easements and services from a Before You Dig
-- (BYDA) response (staging dry run shown to the owner first).
--
--   site_documents  gains the kind byda; a site may hold 40 files (was 20),
--                   because one BYDA enquiry comes back as several files
--   sites.facts     gains the key services: what a person accepted from the
--                   readings, and their answers to the council checks a BYDA
--                   plan can help with (e.g. a power pole within 15 m)
--
-- No existing row changes. The engine request reads neither, so no request
-- hash or stored result moves.
--
-- Who may do what: as before (table grants and RLS already cover both).
-- Viewers can read sites.facts, so services never holds a quote, a reference
-- number or anyone's name. Files and readings stay hidden from Viewers.

alter table public.site_documents
  drop constraint site_documents_kind_check,
  add constraint site_documents_kind_check check (
    kind in ('certificate', 'contract', 'plan', 'sewer_diagram', 'quote', 'term_sheet', 'report', 'flood_certificate', 'appraisal', 'byda')
  );

alter table public.sites
  drop constraint sites_facts_shape,
  add constraint sites_facts_shape check (
    jsonb_typeof(facts) = 'object'
    and facts - array['localProvisions', 'lotSizeMap', 'frontages', 'siteType', 'widthAtBuildingLine', 'lmr', 'siteArea', 'frontage', 'certificate', 'title', 'streetLots', 'proposedLots', 'flood', 'services'] = '{}'::jsonb
  );

comment on column public.sites.facts is
  'Site facts from the planning lookup, documents and the user: {localProvisions, lotSizeMap, frontages, siteType, widthAtBuildingLine, lmr, siteArea, frontage, certificate, title, streetLots, proposedLots, flood, services}, each {value, source, sourceUrl, authority, accepted, runId, at, by}. Viewers can read it: never a quote from a document. See docs/data-model.md.';

-- At most 40 files per site (deleted files don't count).
create or replace function private.site_documents_limit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- One upload at a time per site, so two can't both be the 40th.
  perform pg_advisory_xact_lock(hashtextextended(new.site_id::text, 0));
  if (select count(*) from public.site_documents d
      where d.site_id = new.site_id and d.status <> 'deleted') >= 40 then
    raise exception 'This site already has 40 files' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
