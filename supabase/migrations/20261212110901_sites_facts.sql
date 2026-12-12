-- Pathway engine P1: site facts from the extended planning lookup (approved
-- in principle 12 Dec 2026; staging dry run shown to the owner first).
--
-- sites.facts: facts about the site that have no column of their own, each
-- with where it came from, how much weight that source carries, and whether
-- the user has confirmed it. Keyed by fact:
--   {"localProvisions":     {"value": "Area 2", …},            the LEP's Clause Application Map class
--    "lotSizeMap":          {"value": 460, …},                 the Lot Size Map value (m²)
--    "frontages":           {"value": [{"road", "lengthM", "role", "lane", "majorRoad"}], …}
--    "siteType":            {"value": "mid_block", …},         mid_block | corner | rear_lane | rear_road | no_road
--    "widthAtBuildingLine": {"value": [{"setbackM", "widthM"}], …}
--    "lmr":                 {"value": "outside", …},           outside | inside | check (low and mid-rise housing)
--    "siteArea":            {"value": 624, …},                 authority of sites.site_area_m2
--    "frontage":            {"value": 14.02, …}}               authority of sites.frontage_m
-- Each entry: {value, source, sourceUrl, authority, accepted, runId, at, by}.
-- authority, weakest first: map, cadastre < user < plan (deposited plan or
-- survey) < s10.7 (the certificate, Package C). A difference from a weaker
-- source is shown, never written over a stronger one.
--
-- No entry means "not looked up yet" (and, for site area and frontage, that
-- the column's own source applies), so existing rows, their request hashes
-- and their stored results don't change. Entry contents are validated by the
-- app; the database enforces the shape and the keys.
--
-- No new policies or grants: sites_update already governs who may write the
-- row (Admins; Analysts on sites they created), the table-level grants in
-- …_api_grants.sql cover new columns, and the audit triggers record changes.

alter table public.sites
  add column facts jsonb not null default '{}'::jsonb;

alter table public.sites
  add constraint sites_facts_shape check (
    jsonb_typeof(facts) = 'object'
    and facts - array['localProvisions', 'lotSizeMap', 'frontages', 'siteType', 'widthAtBuildingLine', 'lmr', 'siteArea', 'frontage'] = '{}'::jsonb
  );

comment on column public.sites.facts is
  'Site facts from the planning lookup and the user: {localProvisions, lotSizeMap, frontages, siteType, widthAtBuildingLine, lmr, siteArea, frontage}, each {value, source, sourceUrl, authority, accepted, runId, at, by}. See docs/data-model.md.';
