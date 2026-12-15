-- Package A2: site stages and gates (approved in principle 12 Dec 2026;
-- staging dry run shown to the owner first).
--
-- 1. sites.status gains 'prior_to_offer' (stage 3, due diligence), between
--    'full' and 'offer'. Stages: screening (Quick screen) → full (Full
--    feasibility) → prior_to_offer (Prior to offer) → offer (Offer made), then
--    acquired / not_proceeding. Existing values are unchanged.
--
-- 2. sites.gate_waivers: gate items waived with a reason, keyed by item id:
--      {"full.sales": {"reason": "…", "by": "<user uuid>", "at": "<timestamptz>"}}
--    The price override in place of three confirmed sales is recorded the
--    same way, as the "full.sales" waiver. A waiver stays when the site moves
--    back a stage; the user can withdraw it. The items that can never be
--    waived ("the result calculates", at either gate) have no key here, so the
--    database refuses them too. Entry contents (a non-empty reason, by, at)
--    are validated by the app, which sets "by" and "at" on the server; the
--    database enforces the shape and the keys.
--
-- Gates are checked by the app's server actions (forward moves only; moving
-- back is always allowed). They guide the work, they are not access control:
-- who may change a site is still decided by RLS.
--
-- No new policies or grants: sites_update already governs who may write the
-- row (Admins; Analysts on sites they created), the table-level grants in
-- …_api_grants.sql cover new columns, and the audit triggers record changes
-- ("changed": ["status"] / ["gate_waivers"]). No request hash reads either
-- column, so no stored result goes out of date.

alter table public.sites
  drop constraint sites_status_check;

alter table public.sites
  add constraint sites_status_check check (
    status in ('screening', 'full', 'prior_to_offer', 'offer', 'acquired', 'not_proceeding')
  );

alter table public.sites
  add column gate_waivers jsonb not null default '{}'::jsonb;

alter table public.sites
  add constraint sites_gate_waivers_shape check (
    jsonb_typeof(gate_waivers) = 'object'
    -- only waivable items (never "the result calculates")
    and gate_waivers - array[
      'quick.lookup', 'quick.areaFrontage', 'quick.zone', 'quick.price',
      'full.differences', 'full.unconfirmed', 'full.research', 'full.sales',
      'full.duplicates', 'full.couldntCheck', 'full.pathway'
    ] = '{}'::jsonb
  );

comment on column public.sites.status is
  'Stage: screening (Quick screen), full, prior_to_offer, offer, acquired, not_proceeding. Forward moves pass the stage gate (app). See docs/data-model.md.';

comment on column public.sites.gate_waivers is
  'Gate items waived with a reason, keyed by item id (quick.lookup, quick.areaFrontage, quick.zone, quick.price, full.differences, full.unconfirmed, full.research, full.sales, full.duplicates, full.couldntCheck, full.pathway): {reason, by, at}. See docs/data-model.md.';
