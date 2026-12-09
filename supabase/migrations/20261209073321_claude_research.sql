-- Phase 5c-2: Claude research runs and comparable sales found by research or
-- extracted from a pasted report (approved M5c-2, 8 Dec 2026).
--
-- No new tables, policies or grants: research_runs and sales_evidence keep
-- their RLS policies (runs hidden from Viewers; sales follow the site, and
-- Viewers see unlicensed rows only), the table grants in …_api_grants.sql
-- cover new columns, and the audit triggers record changes. Costs stay in
-- api_usage (5c-1), never on research_runs, which Analysts can read.
--
-- Nothing here changes a stored result or request hash: the engine request
-- reads only included sales (price, adjustment, floor area), and every new
-- sales column has a default that leaves existing rows as they are.

-- ---------------------------------------------------------------------------
-- research_runs.kind
-- ---------------------------------------------------------------------------

-- planning:    a 5a planning lookup (free)
-- research:    a Claude web research run (paid; its cost is in api_usage)
-- paste_sales: a paste-to-extract on the Sales tab (paid)
-- imported:    research carried over from the old tool (Phase 3c import)
alter table public.research_runs
  add column kind text;

update public.research_runs
   set kind = case
     when inputs ->> 'kind' = 'planning' then 'planning'
     when inputs ->> 'kind' in ('research', 'paste_sales') then inputs ->> 'kind'
     else 'imported'
   end;

alter table public.research_runs
  alter column kind set not null,
  alter column kind set default 'planning',
  add constraint research_runs_kind_check check (kind in ('planning', 'research', 'paste_sales', 'imported'));

create index research_runs_site_kind_idx on public.research_runs (site_id, kind, started_at desc);

comment on column public.research_runs.kind is
  'planning (5a lookup), research (Claude web research), paste_sales (Sales tab extraction), imported (old tool). Costs are in api_usage.run_id, not here.';

-- ---------------------------------------------------------------------------
-- sales_evidence: research and paste sales
-- ---------------------------------------------------------------------------

alter table public.sales_evidence
  -- Confirmed. Existing rows (manual, imported) count as confirmed, so nothing
  -- about them changes. Research and paste rows arrive unconfirmed.
  add column accepted            boolean not null default true,
  add column new_build           boolean,
  -- A short summary in our own words, never copied listing text (owner, 5c Q2).
  add column description         text check (char_length(description) <= 280),
  add column adj_reason          text check (char_length(adj_reason) <= 200),
  add column distance_m          numeric check (distance_m >= 0),
  -- Month-only sale dates are stored as the 1st, as the import already does.
  add column sold_date_precision text not null default 'day' check (sold_date_precision in ('day', 'month')),
  -- Normalised address, set by the app; with the sale month, the de-duplication key.
  add column address_key         text check (char_length(address_key) between 1 and 300),
  -- Where research saw it: a page it opened, or only a search result (owner, 5c Q4).
  add column seen_in             text check (seen_in in ('opened', 'search_only')),
  add column run_id              uuid;

-- A sale can point at the run that found it; the run must be on the same
-- site, so (id, site_id) is made a key of research_runs (as scenarios has;
-- id is already unique, so no existing row can break it). Deleting the run
-- keeps the sale and clears only run_id.
alter table public.research_runs
  add constraint research_runs_id_site_id_key unique (id, site_id);

alter table public.sales_evidence
  add constraint sales_evidence_run_fk
    foreign key (run_id, site_id) references public.research_runs (id, site_id)
    on delete set null (run_id);

create index sales_evidence_run_id_idx on public.sales_evidence (run_id);

-- A sale found by research or extracted from a paste can't count in the price
-- until someone ticks Confirmed (owner decision; nothing is confirmed automatically).
alter table public.sales_evidence
  add constraint sales_evidence_confirm_before_use check (
    source not in ('claude', 'paste') or accepted or not included
  );

-- Sales found by Claude come from listing portals: licensed = true for now,
-- so Viewers and public links don't see them (owner, 5c Q2; revisit in Phase 6).
alter table public.sales_evidence
  add constraint sales_evidence_claude_licensed check (
    source <> 'claude' or licensed
  );

-- One row per site, normalised address and sale month.
create unique index sales_evidence_site_address_month_key
  on public.sales_evidence (site_id, address_key, (date_trunc('month', sold_date::timestamp)))
  where address_key is not null and sold_date is not null;

comment on column public.sales_evidence.accepted is
  'Confirmed. false = found by research or extracted from a paste and not yet checked; such rows can''t be included in the price (sales_evidence_confirm_before_use).';
comment on column public.sales_evidence.seen_in is
  'Research sales: opened (a page research opened) or search_only (seen only in a search result). Null for other sources.';
comment on column public.sales_evidence.address_key is
  'Normalised address (set by the app). With the sale month, unique per site.';
