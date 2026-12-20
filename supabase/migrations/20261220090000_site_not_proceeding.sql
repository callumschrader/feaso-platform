-- Package A3: "Not proceeding" as the archive (staging dry run shown to the
-- owner first).
--
-- sites.not_proceeding: why a site was set to Not proceeding, when, by whom,
-- and the stage it came from, so it can be restored to that stage:
--   {"reason": "...", "from": "full", "by": "<user uuid>", "at": "<timestamptz>"}
-- "from" is null when the earlier stage isn't known (the backfill below);
-- those sites reopen through the gates, as before. The app sets "from", "by"
-- and "at" on the server and clears the column on restore. The database
-- enforces the shape, the reason's length (3 to 300 characters) and that every
-- Not proceeding site has one.
--
-- No new policies or grants: sites_update already governs who may write
-- (Admins; Analysts on sites they created), table-level grants cover new
-- columns, and the audit trigger records the change. Anyone who can read a
-- site can read its reason. No request hash reads this column, so no stored
-- result goes out of date.

alter table public.sites
  add column not_proceeding jsonb;

-- Sites already at Not proceeding: nobody recorded why, or from which stage.
update public.sites
   set not_proceeding = jsonb_build_object(
         'reason', 'Set before reasons were recorded',
         'from', null,
         'by', null,
         'at', null)
 where status = 'not_proceeding';

alter table public.sites
  add constraint sites_not_proceeding_shape check (
    not_proceeding is null
    or (
      jsonb_typeof(not_proceeding) = 'object'
      and not_proceeding ?& array['reason', 'from', 'by', 'at']
      and not_proceeding - array['reason', 'from', 'by', 'at'] = '{}'::jsonb
      and jsonb_typeof(not_proceeding -> 'reason') = 'string'
      and char_length(btrim(not_proceeding ->> 'reason')) between 3 and 300
      and (
        jsonb_typeof(not_proceeding -> 'from') = 'null'
        or (not_proceeding ->> 'from') in ('screening', 'full', 'prior_to_offer', 'offer', 'acquired')
      )
    )
  ),
  add constraint sites_not_proceeding_reason check (
    status <> 'not_proceeding' or not_proceeding is not null
  );

comment on column public.sites.not_proceeding is
  'Why the site is Not proceeding, and the stage to restore it to: {reason, from, by, at}. Null otherwise. See docs/data-model.md.';
