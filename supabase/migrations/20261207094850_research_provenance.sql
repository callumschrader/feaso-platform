-- Phase 5a: where site values came from, and research runs that record their
-- inputs, progress per step and the values they proposed (approved M5a,
-- 7 Dec 2026).
--
-- sites.field_meta: source and "Confirmed" flag for site fields that have no
-- flag of their own (the planning controls carry {value, source, accepted}
-- in sites.controls; site area and frontage have their own columns since
-- 4b-3). Keyed by field:
--   {"zone":           {"source": "NSW Planning Portal, Land Zoning (Canterbury-Bankstown LEP 2023)",
--                       "sourceUrl": "https://…", "accepted": false, "runId": "<uuid>", "at": "<timestamptz>"},
--    "permissibility": {…}, "council": {…}, "lotDp": {…}, "location": {…}, "pathway": {…},
--    "checks":         {"<checklist item>": {…}}}
-- A field without an entry counts as confirmed (the 4b-3 convention), so
-- existing rows, their request hashes and their stored results don't change.
-- Entry contents are validated by the app; the database enforces the shape
-- and the keys.
--
-- research_runs.inputs:    what the run was asked (address, development type, options).
-- research_runs.steps:     progress per step, so one failed step doesn't lose the
--                          others: {"planning": {"status": "ok", "startedAt": …, "finishedAt": …, "error": null}, …}
-- research_runs.proposals: every value the run proposed and what became of it:
--                          [{"field": "maxHt", "value": 8.5, "source": "…", "sourceUrl": "…",
--                            "outcome": "filled|pending|accepted|rejected|same", "decidedBy": …, "decidedAt": …}]
--
-- No new policies or grants: sites_update and research_runs_update already
-- govern who may write these rows (Admins; Analysts on sites they created;
-- research runs hidden from Viewers), the table-level grants in
-- …_api_grants.sql cover new columns, and the audit triggers record changes.

alter table public.sites
  add column field_meta jsonb not null default '{}'::jsonb;

alter table public.sites
  add constraint sites_field_meta_shape check (
    jsonb_typeof(field_meta) = 'object'
    and field_meta - array['zone', 'permissibility', 'council', 'lotDp', 'location', 'pathway', 'checks'] = '{}'::jsonb
    and (not field_meta ? 'checks' or jsonb_typeof(field_meta -> 'checks') = 'object')
  );

comment on column public.sites.field_meta is
  'Source and Confirmed flag for zone, permissibility, council, lotDp, location, pathway and checklist items (checks.<item>): {source, sourceUrl, accepted, runId, at}. No entry = confirmed. See docs/data-model.md.';

alter table public.research_runs
  add column inputs    jsonb,
  add column steps     jsonb not null default '{}'::jsonb,
  add column proposals jsonb not null default '[]'::jsonb;

alter table public.research_runs
  add constraint research_runs_steps_shape check (jsonb_typeof(steps) = 'object'),
  add constraint research_runs_proposals_shape check (jsonb_typeof(proposals) = 'array');

comment on column public.research_runs.steps is
  'Progress per research step: {"planning": {status, startedAt, finishedAt, error}, …}. See docs/data-model.md.';
comment on column public.research_runs.proposals is
  'Values the run proposed and their outcome (filled, pending, accepted, rejected, same). See docs/data-model.md.';
