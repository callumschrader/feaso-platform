-- Pathway engine P4: adopting a recommended pathway (approved in principle
-- 12 Dec 2026; staging dry run shown to the owner first).
--
-- 1. scenarios.dev_pathway: the pathway the feasibility models. Null = never
--    adopted: the dual occupancy model, exactly as before. Two-dwelling
--    (duplex) scenarios only.
-- 2. scenarios.pathway_eval: the evaluation as it stood when the pathway was
--    adopted (options, tests, ranking, floor area rule). It never holds
--    individual sales, because Viewers can read scenarios.
-- 3. sites.pathway_decision: who adopted what, when, what was recommended, the
--    reason for an override, the lot areas, and the values replaced (for undo).
--    The approval route also goes in the existing sites.pathway.
--
-- No backfill: existing rows get null, so no request hash or stored result
-- moves. No new policies or grants: scenarios_update and sites_update already
-- govern who may write (Admins; Analysts on sites they created), table-level
-- grants cover new columns, and the audit triggers record the changes. The app
-- validates the contents and sets "by" and "at" on the server; the database
-- enforces the shape and the keys.

alter table public.scenarios
  add column dev_pathway text,
  add column pathway_eval jsonb;

alter table public.scenarios
  add constraint scenarios_dev_pathway_check check (
    dev_pathway is null
    or (dev_type = 'duplex' and dev_pathway in ('dual_occ_torrens', 'semi_torrens'))
  ),
  add constraint scenarios_pathway_eval_shape check (
    pathway_eval is null or jsonb_typeof(pathway_eval) = 'object'
  );

alter table public.sites
  add column pathway_decision jsonb;

alter table public.sites
  add constraint sites_pathway_decision_shape check (
    pathway_decision is null
    or (
      jsonb_typeof(pathway_decision) = 'object'
      and pathway_decision ?& array['pathway', 'route', 'by', 'at']
      and pathway_decision - array[
        'pathway', 'route', 'recommended', 'reason', 'lots', 'before', 'wrote', 'by', 'at'
      ] = '{}'::jsonb
    )
  );

comment on column public.scenarios.dev_pathway is
  'Adopted pathway: dual_occ_torrens or semi_torrens. Null = not adopted (dual occupancy model, as before P4). See docs/data-model.md.';
comment on column public.scenarios.pathway_eval is
  'Pathway evaluation as at adoption (never individual sales). See docs/data-model.md.';
comment on column public.sites.pathway_decision is
  'Adopted pathway and route: {pathway, route, recommended, reason, lots, before, wrote, by, at}. See docs/data-model.md.';
