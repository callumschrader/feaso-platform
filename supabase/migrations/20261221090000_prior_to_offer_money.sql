-- Package C2a: contributions, quotes, lender terms and firming up allowances
-- (plan docs/plans/package-c2a-money.md; staging dry run shown to the owner
-- first).
--
-- Who may do what (as for documents, C1):
--   files                  Admins (2FA) and the site's owner only
--   quotes, lender_terms   read: Admins, and Analysts who can read the site;
--                          write: Admins and the site's owner
--   Viewers                neither
-- scenarios.contributions is readable by everyone who can read the site
-- (Viewers included), like the cost inputs beside it: council rates only.
--
-- No existing row is changed, and no request hash reads anything added here,
-- so no stored result or list count goes out of date.

-- ---------------------------------------------------------------------------
-- 1. site_documents: three more kinds
-- ---------------------------------------------------------------------------

alter table public.site_documents
  drop constraint site_documents_kind_check,
  add constraint site_documents_kind_check check (
    kind in ('certificate', 'contract', 'plan', 'sewer_diagram', 'quote', 'term_sheet', 'report')
  );

-- ---------------------------------------------------------------------------
-- 2. quotes: a demolition or build quote, or a quote or report supporting one
--    checklist allowance
-- ---------------------------------------------------------------------------

-- No column for a business, person, ABN, licence or contact, on purpose.
create table public.quotes (
  id               uuid primary key default gen_random_uuid(),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  org_id           uuid not null,
  site_id          uuid not null,
  created_by       uuid default auth.uid() references auth.users (id) on delete set null,
  -- The file and the reading it came from; both null when entered by hand.
  document_id      uuid,
  run_id           uuid,
  scope            text not null check (scope in ('demolition', 'build', 'allowance')),
  -- As written on the quote. A report may have no amount.
  amount_stated    numeric check (amount_stated >= 0),
  gst_basis        text check (gst_basis in ('ex', 'inc')),
  -- What the feasibility uses. Set when a person applies the quote.
  amount_ex_gst    numeric check (amount_ex_gst >= 0),
  floor_area_m2    numeric check (floor_area_m2 > 0),
  lines            jsonb not null default '[]'::jsonb check (jsonb_typeof(lines) = 'array'),
  inclusions       jsonb not null default '[]'::jsonb check (jsonb_typeof(inclusions) = 'array'),
  exclusions       jsonb not null default '[]'::jsonb check (jsonb_typeof(exclusions) = 'array'),
  issued_on        date,
  expires_on       date,
  -- The checklist item whose allowance it supports.
  allowance_item   text check (char_length(allowance_item) between 1 and 120),
  -- received: on file, changes nothing; applied: used in the feasibility;
  -- superseded: another took its place; withdrawn: undone by a person.
  status           text not null default 'received' check (status in ('received', 'applied', 'superseded', 'withdrawn')),
  -- {before, wrote, by, at}: what applying replaced and wrote, for Undo.
  applied          jsonb,
  unique (id, site_id),
  foreign key (site_id, org_id) references public.sites (id, org_id) on delete cascade,
  constraint quotes_document_fk foreign key (document_id, site_id)
    references public.site_documents (id, site_id) on delete set null (document_id),
  constraint quotes_run_fk foreign key (run_id, site_id)
    references public.research_runs (id, site_id) on delete set null (run_id),
  constraint quotes_gst check (amount_stated is null or gst_basis is not null or status = 'received'),
  constraint quotes_allowance check (scope <> 'allowance' or allowance_item is not null),
  constraint quotes_applied_shape check (
    (status = 'received' and applied is null)
    or (
      status <> 'received'
      and applied is not null
      and jsonb_typeof(applied) = 'object'
      and applied ?& array['before', 'wrote', 'by', 'at']
      and applied - array['before', 'wrote', 'by', 'at'] = '{}'::jsonb
      and (scope = 'allowance' or amount_ex_gst is not null)
    )
  )
);

create index quotes_site_id_idx on public.quotes (site_id, created_at desc);
create index quotes_org_id_idx on public.quotes (org_id);
create index quotes_document_id_idx on public.quotes (document_id);
create index quotes_run_id_idx on public.quotes (run_id);

-- One applied demolition quote, one applied build quote and one applied quote
-- or report per allowance, so nothing is counted twice.
create unique index quotes_one_applied_scope on public.quotes (site_id, scope)
  where status = 'applied' and scope <> 'allowance';
create unique index quotes_one_applied_allowance on public.quotes (site_id, allowance_item)
  where status = 'applied' and allowance_item is not null;

create trigger quotes_updated_at
  before update on public.quotes
  for each row execute function private.set_updated_at();

create trigger quotes_lock_columns
  before update on public.quotes
  for each row execute function private.lock_columns('org_id', 'site_id', 'scope', 'created_at');

create trigger quotes_audit
  after insert or update or delete on public.quotes
  for each row execute function private.audit_row_change();

alter table public.quotes enable row level security;

create policy quotes_select on public.quotes
  for select to authenticated
  using (private.can_author(org_id) and private.can_read_site(site_id));

create policy quotes_insert on public.quotes
  for insert to authenticated
  with check (private.can_write_site(site_id) and created_by = (select auth.uid()));

create policy quotes_update on public.quotes
  for update to authenticated
  using (private.can_write_site(site_id))
  with check (private.can_write_site(site_id));

create policy quotes_delete on public.quotes
  for delete to authenticated
  using (private.can_write_site(site_id));

revoke all on public.quotes from public, anon, authenticated, service_role;
grant select, insert, update, delete on public.quotes to authenticated, service_role;

comment on table public.quotes is
  'Quotes and reports for a site (Package C2a). No names, ABNs or contacts. Hidden from Viewers. See docs/data-model.md.';

-- ---------------------------------------------------------------------------
-- 3. lender_terms: the document it came from, fees, bases and dates
-- ---------------------------------------------------------------------------

-- The table is from Phase 1 and the app has never written to it. Which term
-- sheet a feasibility uses is scenarios.lender_terms_id (also already there).
alter table public.lender_terms
  add column document_id uuid,
  add column run_id      uuid,
  -- What each limit is a percentage of.
  add column lcr_basis   text check (lcr_basis in ('incl_finance', 'excl_finance')),
  add column lvr_basis   text check (lvr_basis in ('grv_inc_gst', 'grv_ex_gst')),
  -- Other lender charges: [{label, percent | amount, basis}].
  add column fees        jsonb not null default '[]'::jsonb check (jsonb_typeof(fees) = 'array'),
  add column issued_on   date,
  add column expires_on  date,
  -- {before, wrote, by, at}, as for quotes.
  add column applied     jsonb,
  add constraint lender_terms_document_fk foreign key (document_id, site_id)
    references public.site_documents (id, site_id) on delete set null (document_id),
  add constraint lender_terms_run_fk foreign key (run_id, site_id)
    references public.research_runs (id, site_id) on delete set null (run_id),
  add constraint lender_terms_applied_shape check (
    applied is null
    or (
      jsonb_typeof(applied) = 'object'
      and applied ?& array['before', 'wrote', 'by', 'at']
      and applied - array['before', 'wrote', 'by', 'at'] = '{}'::jsonb
    )
  );

create index lender_terms_document_id_idx on public.lender_terms (document_id);
create index lender_terms_run_id_idx on public.lender_terms (run_id);

comment on column public.lender_terms.lender is
  'The lender (a business name, kept since Package C2a). Never a person: brokers'' and bank officers'' names, emails and phone numbers are stripped.';

-- ---------------------------------------------------------------------------
-- 4. scenarios.contributions: what the contributions figure is made of
-- ---------------------------------------------------------------------------

-- {items: [{id, label, amount, basis, source, sourceUrl, checked}], by, at}.
-- The engine still reads inputs.contrib alone; the app writes both together.
alter table public.scenarios
  add column contributions jsonb,
  add constraint scenarios_contributions_shape check (
    contributions is null
    or (
      jsonb_typeof(contributions) = 'object'
      and contributions ?& array['items', 'by', 'at']
      and contributions - array['items', 'by', 'at'] = '{}'::jsonb
      and jsonb_typeof(contributions -> 'items') = 'array'
    )
  );

comment on column public.scenarios.contributions is
  'The contributions behind inputs.contrib, each with its source and date checked (Package C2a). Null = one figure, as before. Viewers can read it. See docs/data-model.md.';

-- ---------------------------------------------------------------------------
-- 5. Audit log: don't copy quote or term sheet contents when a row is deleted
-- ---------------------------------------------------------------------------

-- As in site_documents, with the last five added.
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
                       'lines', 'inclusions', 'exclusions', 'fees', 'applied'];
$$;
