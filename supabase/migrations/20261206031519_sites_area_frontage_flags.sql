-- Phase 4b-3: "Confirmed" flags and sources for site area and frontage
-- (approved option A), matching the {value, source, accepted} shape the
-- planning controls already use.
--
-- Default true (confirmed): the imported convention is that a value without a
-- flag counts as confirmed, so existing rows, and their stored results, don't
-- change. The app sets false where a value isn't checked yet (New site; a
-- value changed since it was confirmed); the engine then treats tests that
-- rely on it as unresolved (calc-spec §12, Q3-4b).
--
-- No new policies or grants: sites_update already governs who may write the
-- row, the table-level grants in …_api_grants.sql cover new columns, and the
-- audit trigger records changes.

alter table public.sites
  add column site_area_accepted boolean not null default true,
  add column site_area_source   text,
  add column frontage_accepted  boolean not null default true,
  add column frontage_source    text;

comment on column public.sites.site_area_accepted is 'false = site area not yet confirmed; standards tests using it are unresolved. See docs/data-model.md.';
comment on column public.sites.frontage_accepted is 'false = frontage not yet confirmed; standards tests using it are unresolved. See docs/data-model.md.';
