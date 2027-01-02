-- State rules recheck. Two checks allow more keys. No row changes, and no policy
-- or grant changes.
--
-- 1. sites.facts: three answers only a person can give.
--   lodgement             when the DA or CDC was lodged, or is planned to be
--   variationCertificate  the council's answer to a complying development variation
--   floodCertification    the building area against cl 3B.5's five categories
-- Viewers can read them: never a name, a reference number or a quote.
alter table public.sites
  drop constraint sites_facts_shape,
  add constraint sites_facts_shape check (
    jsonb_typeof(facts) = 'object'
    and facts - array['localProvisions', 'lotSizeMap', 'frontages', 'siteType', 'widthAtBuildingLine', 'lmr', 'siteArea', 'frontage', 'certificate', 'title', 'streetLots', 'proposedLots', 'flood', 'services', 'contributionsArea', 'lodgement', 'variationCertificate', 'floodCertification'] = '{}'::jsonb
  );

comment on column public.sites.facts is
  'Site facts from the planning lookup, documents and the user: {localProvisions, lotSizeMap, frontages, siteType, widthAtBuildingLine, lmr, siteArea, frontage, certificate, title, streetLots, proposedLots, flood, services, contributionsArea, lodgement, variationCertificate, floodCertification}, each {value, source, sourceUrl, authority, accepted, runId, at, by}. Viewers can read it: never a quote from a document. See docs/data-model.md.';

-- 2. sites.pathway_decision: mayRefuse is set when someone adopts complying
--    development that still needs a variation certificate, having ticked that
--    the council may refuse it.
alter table public.sites
  drop constraint sites_pathway_decision_shape,
  add constraint sites_pathway_decision_shape check (
    pathway_decision is null
    or (
      jsonb_typeof(pathway_decision) = 'object'
      and pathway_decision ?& array['pathway', 'route', 'by', 'at']
      and pathway_decision - array[
        'pathway', 'route', 'recommended', 'reason', 'lots', 'before', 'wrote', 'by', 'at', 'mayRefuse'
      ] = '{}'::jsonb
      and (not pathway_decision ? 'mayRefuse' or pathway_decision->'mayRefuse' = 'true'::jsonb)
    )
  );

comment on column public.sites.pathway_decision is
  'Adopted pathway and route: {pathway, route, recommended, reason, lots, before, wrote, by, at, mayRefuse}. See docs/data-model.md.';
