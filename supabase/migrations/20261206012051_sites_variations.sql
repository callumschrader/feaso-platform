-- Phase 4b-2: "variation sought" on a failed development standard (e.g. cl 4.6).
--
-- sites.variations holds one entry per standards test for which a variation
-- is sought, keyed by test id:
--   {"frontage": {"clause": "cl 4.6", "note": "…", "setBy": "<uuid>", "setAt": "<timestamptz>"}}
-- The engine (1.2.0) treats a failed test with an entry as unresolved
-- ("Fails: variation sought"), so the verdict is at best Marginal.
--
-- No new policies or grants: sites_update already governs who may write the
-- row (Admins; Analysts on sites they created), the table-level grants in
-- …_api_grants.sql cover new columns, and the audit trigger records the
-- change ("changed": ["variations"]). Entry contents (required note, clause)
-- are validated by the app; the database enforces the shape and the keys.

alter table public.sites
  add column variations jsonb not null default '{}'::jsonb;

alter table public.sites
  add constraint sites_variations_shape check (
    jsonb_typeof(variations) = 'object'
    -- only tests that can be varied (never permissibility)
    and variations - array['siteArea', 'frontage', 'fsr', 'height', 'subdivision'] = '{}'::jsonb
  );

comment on column public.sites.variations is
  'Variations sought on failed standards, keyed by test id (siteArea, frontage, fsr, height, subdivision): {clause, note, setBy, setAt}. See docs/data-model.md.';
