-- Package D2 (feedback round 1): where the sale price came from, and an
-- appraisal or valuation as sales evidence (staging dry run shown to the owner
-- first).
--
--   scenarios.sale_price   who set the price, when, why and for what floor
--                          area, with up to 10 earlier prices
--   scenarios.appraisal    the appraisal or valuation a person applied
--   site_documents         gains the kind appraisal
--
-- The engine still reads inputs.priceOverride. Both columns start null on every
-- existing row, which means "as before", so no request hash or stored result
-- moves. The Sites list's saved counts go stale once (LIST_VERSION 5 does that
-- anyway) and refresh when a site is next opened or saved.
--
-- Who may do what: as for the rest of the row (table grants and RLS already
-- cover new columns). Members who can read the site read them, Viewers too, so
-- neither holds a sale, a quote from the document or anyone's name. The file
-- and its reading stay hidden from Viewers, as for every document.

alter table public.scenarios
  -- {choice, price, gfa, reason, by, at, history: [{same, without history}]}
  -- choice typed: inputs.priceOverride is a person's price, for a dwelling of
  -- gfa m2. choice median: worked out from the sales each time.
  add column sale_price jsonb,
  -- {kind, value, low, high, gfa, productGfa, issued, runId, by, at}
  add column appraisal  jsonb;

alter table public.scenarios
  add constraint scenarios_sale_price_shape check (
    sale_price is null
    or (
      jsonb_typeof(sale_price) = 'object'
      and sale_price ?& array['choice', 'price', 'gfa', 'reason', 'by', 'at']
      and sale_price - array['choice', 'price', 'gfa', 'reason', 'by', 'at', 'history'] = '{}'::jsonb
      and sale_price ->> 'choice' in ('typed', 'median')
      and jsonb_typeof(sale_price -> 'price') in ('number', 'null')
      and jsonb_typeof(sale_price -> 'gfa') in ('number', 'null')
      and (
        not sale_price ? 'history'
        or (jsonb_typeof(sale_price -> 'history') = 'array' and jsonb_array_length(sale_price -> 'history') <= 10)
      )
      and pg_column_size(sale_price) <= 16384
    )
  ),
  add constraint scenarios_appraisal_shape check (
    appraisal is null
    or (
      jsonb_typeof(appraisal) = 'object'
      and appraisal ?& array['kind', 'value', 'gfa', 'productGfa', 'issued', 'runId', 'by', 'at']
      and appraisal - array['kind', 'value', 'low', 'high', 'gfa', 'productGfa', 'issued', 'runId', 'by', 'at'] = '{}'::jsonb
      and appraisal ->> 'kind' in ('agent', 'valuer')
      and jsonb_typeof(appraisal -> 'value') = 'number'
      and jsonb_typeof(appraisal -> 'issued') = 'string'
    )
  );

comment on column public.scenarios.sale_price is
  'Where the sale price came from (Package D2): {choice typed|median, price, gfa, reason, by, at, history}. Null = never recorded: inputs.priceOverride, else the plain median. Viewers can read it: no sales. See docs/data-model.md.';
comment on column public.scenarios.appraisal is
  'The appraisal or valuation applied as sales evidence (Package D2): figures, floor area and date only. Viewers can read it: no names, no quotes. See docs/data-model.md.';

alter table public.site_documents
  drop constraint site_documents_kind_check,
  add constraint site_documents_kind_check check (
    kind in ('certificate', 'contract', 'plan', 'sewer_diagram', 'quote', 'term_sheet', 'report', 'flood_certificate', 'appraisal')
  );

-- Audit log: a deleted scenario's copy leaves these out, like its inputs. As in
-- c3_offer_pack, with the last two added.
create or replace function private.audit_trim(p_row jsonb)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select p_row - array['controls', 'checks', 'product', 'inputs', 'results',
                       'snapshot', 'step_planning', 'step_claude', 'step_sales',
                       'defaults', 'conditions',
                       'step_document', 'proposals', 'facts',
                       'lines', 'inclusions', 'exclusions', 'fees', 'applied',
                       'risks',
                       'sale_price', 'appraisal'];
$$;
