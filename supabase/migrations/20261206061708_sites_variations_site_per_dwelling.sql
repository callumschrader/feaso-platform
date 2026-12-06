-- Phase 4c-2: allow a variation to be sought on the townhouse standard
-- "site area per dwelling" (test id sitePerDwelling, calc-spec §10 / §12 T-4).
--
-- Only the list of allowed keys changes. The shape rule is the same as in
-- 20261206012051_sites_variations.sql: an object, never permissibility.
-- Existing rows only use the five original keys, so they all still pass.
-- No new policies or grants: sites_update already governs who may write.
-- Drop and re-add in one transaction (migrations run in a transaction).

alter table public.sites
  drop constraint sites_variations_shape;

alter table public.sites
  add constraint sites_variations_shape check (
    jsonb_typeof(variations) = 'object'
    -- only tests that can be varied (never permissibility)
    and variations - array['siteArea', 'sitePerDwelling', 'frontage', 'fsr', 'height', 'subdivision'] = '{}'::jsonb
  );

comment on column public.sites.variations is
  'Variations sought on failed standards, keyed by test id (siteArea, sitePerDwelling, frontage, fsr, height, subdivision): {clause, note, setBy, setAt}. See docs/data-model.md.';
