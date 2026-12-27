-- Package D3 (feedback round 1): why the recommended pathway changed (staging
-- dry run shown to the owner first).
--
--   pathway_history   one row when a site's recommendation is first recorded,
--                     then one each time it changes. Never edited.
--
-- A table, not a column: the figures are residual land values at an assumed
-- price, which Viewers aren't shown, and Viewers can read sites and scenarios.
-- Read by Admins and by Analysts who can read the site; added by Admins and the
-- site's owner. No update or delete: rows go only when their site is deleted.
--
-- No existing row is touched, and the engine request reads none of it, so no
-- request hash or stored result moves.

create table public.pathway_history (
  id          uuid primary key default gen_random_uuid(),
  created_at  timestamptz not null default now(),
  org_id      uuid not null,
  site_id     uuid not null,
  created_by  uuid default auth.uid() references auth.users (id) on delete set null,
  -- 1, 2, 3 … per site: two people opening a site at once can't both record a change.
  seq         integer not null check (seq >= 1),
  -- Option keys, e.g. "semi_torrens:DA". previous is null on the first row.
  previous    text check (char_length(previous) <= 40),
  recommended text not null check (char_length(recommended) <= 40),
  -- What moved it, as shown: [{"field", "label", "from", "to", "alone"}], and the
  -- two options' residual land values before and after.
  detail      jsonb not null default '{}'::jsonb,
  -- The comparison's inputs, to work out the next change. Never a sale: only the
  -- price and floor area worked out from them.
  basis       jsonb not null,
  foreign key (site_id, org_id) references public.sites (id, org_id) on delete cascade,
  constraint pathway_history_seq unique (site_id, seq),
  constraint pathway_history_first check ((seq = 1) = (previous is null)),
  constraint pathway_history_detail check (jsonb_typeof(detail) = 'object' and pg_column_size(detail) <= 16384),
  constraint pathway_history_basis check (jsonb_typeof(basis) = 'object' and pg_column_size(basis) <= 65536)
);

create index pathway_history_org_id_idx on public.pathway_history (org_id);

create trigger pathway_history_audit
  after insert or update or delete on public.pathway_history
  for each row execute function private.audit_row_change();

comment on table public.pathway_history is
  'Each change of a site''s recommended pathway and what moved it (Package D3). No sales. Hidden from Viewers. See docs/data-model.md.';

alter table public.pathway_history enable row level security;

create policy pathway_history_select on public.pathway_history
  for select to authenticated
  using (private.can_author(org_id) and private.can_read_site(site_id));

create policy pathway_history_insert on public.pathway_history
  for insert to authenticated
  with check (private.can_write_site(site_id));

revoke all on public.pathway_history from public, anon, authenticated, service_role;
grant select, insert on public.pathway_history to authenticated, service_role;

-- Audit log: a deleted row's copy leaves these out. As in d2_sale_price, with
-- the last two added.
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
                       'sale_price', 'appraisal',
                       'basis', 'detail'];
$$;
