-- Package C2a, amend (owner's preview feedback, 21 Dec 2026): applied quotes,
-- lender terms and contributions keep their earlier versions, so Undo steps
-- back one change and each item shows who changed what, when.
--
-- No new columns and no data change. The three shape checks gain optional keys:
--   quotes.applied, lender_terms.applied: previous (the version replaced),
--     edited (changed by hand after a document was read), changes (text list)
--   scenarios.contributions: changes, history (up to 10 earlier versions)

alter table public.quotes
  drop constraint quotes_applied_shape,
  add constraint quotes_applied_shape check (
    (status = 'received' and applied is null)
    or (
      status <> 'received'
      and applied is not null
      and jsonb_typeof(applied) = 'object'
      and applied ?& array['before', 'wrote', 'by', 'at']
      and applied - array['before', 'wrote', 'by', 'at', 'previous', 'edited', 'changes'] = '{}'::jsonb
      and (not applied ? 'previous' or jsonb_typeof(applied -> 'previous') = 'string')
      and (not applied ? 'edited' or jsonb_typeof(applied -> 'edited') = 'boolean')
      and (not applied ? 'changes' or jsonb_typeof(applied -> 'changes') = 'array')
      and (scope = 'allowance' or amount_ex_gst is not null)
    )
  );

alter table public.lender_terms
  drop constraint lender_terms_applied_shape,
  add constraint lender_terms_applied_shape check (
    applied is null
    or (
      jsonb_typeof(applied) = 'object'
      and applied ?& array['before', 'wrote', 'by', 'at']
      and applied - array['before', 'wrote', 'by', 'at', 'previous', 'edited', 'changes'] = '{}'::jsonb
      and (not applied ? 'previous' or jsonb_typeof(applied -> 'previous') = 'string')
      and (not applied ? 'edited' or jsonb_typeof(applied -> 'edited') = 'boolean')
      and (not applied ? 'changes' or jsonb_typeof(applied -> 'changes') = 'array')
    )
  );

alter table public.scenarios
  drop constraint scenarios_contributions_shape,
  add constraint scenarios_contributions_shape check (
    contributions is null
    or (
      jsonb_typeof(contributions) = 'object'
      and contributions ?& array['items', 'by', 'at']
      and contributions - array['items', 'by', 'at', 'changes', 'history'] = '{}'::jsonb
      and jsonb_typeof(contributions -> 'items') = 'array'
      and (not contributions ? 'changes' or jsonb_typeof(contributions -> 'changes') = 'array')
      and (
        not contributions ? 'history'
        or (jsonb_typeof(contributions -> 'history') = 'array' and jsonb_array_length(contributions -> 'history') <= 10)
      )
    )
  );

comment on column public.scenarios.contributions is
  'The contributions behind inputs.contrib, each with its source and date checked (Package C2a), with what the last save changed and up to 10 earlier versions for Undo. Null = one figure, as before. Viewers can read it. See docs/data-model.md.';
