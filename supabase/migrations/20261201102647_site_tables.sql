-- Phase 3a / 2: sites and site-level tables.
-- Source of truth: docs/data-model.md.
--
-- Child tables reference sites by (site_id, org_id) so a child row can never
-- sit in a different organisation from its site (approved addition 3a).

-- ---------------------------------------------------------------------------
-- sites
-- ---------------------------------------------------------------------------

create table public.sites (
  id                 uuid primary key default gen_random_uuid(),
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  org_id             uuid not null references public.organisations (id) on delete cascade,
  created_by         uuid default auth.uid() references auth.users (id) on delete set null,
  name               text not null,
  address            text,
  lat                double precision,
  lng                double precision,
  lot_dp             text,
  council            text,
  site_area_m2       numeric,
  frontage_m         numeric,
  zone               text,
  permissibility     text check (permissibility in ('Permitted', 'Prohibited', 'Check')),
  pathway            text,
  controls           jsonb not null default '{}'::jsonb,
  checks             jsonb not null default '{}'::jsonb,
  status             text not null default 'screening'
                       check (status in ('screening', 'full', 'offer', 'acquired', 'not_proceeding')),
  research_status    text not null default 'none'
                       check (research_status in ('none', 'requested', 'running', 'done', 'failed')),
  visibility         text not null default 'private'
                       check (visibility in ('private', 'organisation')),
  active_scenario_id uuid, -- FK added below, after scenarios exists
  unique (id, org_id)
);

create index sites_org_id_idx on public.sites (org_id);
create index sites_created_by_idx on public.sites (created_by);

create trigger sites_updated_at
  before update on public.sites
  for each row execute function private.set_updated_at();

create trigger sites_lock_columns
  before update on public.sites
  for each row execute function private.lock_columns('org_id', 'created_by');

-- ---------------------------------------------------------------------------
-- lender_terms (before scenarios, which reference it)
-- ---------------------------------------------------------------------------

create table public.lender_terms (
  id                    uuid primary key default gen_random_uuid(),
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  org_id                uuid not null references public.organisations (id) on delete cascade,
  site_id               uuid, -- null = organisation-wide
  lender                text,
  facility_limit        numeric,
  lcr_pct               numeric,
  lvr_pct               numeric,
  interest_rate_pct     numeric,
  establishment_fee_pct numeric,
  line_fee_pct          numeric,
  term_months           int,
  presales_required     text,
  equity_required       text,
  conditions            jsonb not null default '[]'::jsonb,
  file_path             text,
  unique (id, org_id),
  foreign key (site_id, org_id) references public.sites (id, org_id) on delete cascade
);

create index lender_terms_org_id_idx on public.lender_terms (org_id);
create index lender_terms_site_id_idx on public.lender_terms (site_id);

create trigger lender_terms_updated_at
  before update on public.lender_terms
  for each row execute function private.set_updated_at();

create trigger lender_terms_lock_columns
  before update on public.lender_terms
  for each row execute function private.lock_columns('org_id', 'site_id');

-- ---------------------------------------------------------------------------
-- scenarios
-- ---------------------------------------------------------------------------

create table public.scenarios (
  id              uuid primary key default gen_random_uuid(),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  org_id          uuid not null,
  site_id         uuid not null,
  name            text not null,
  dev_type        text not null check (dev_type in ('duplex', 'townhouses')),
  mode            text not null default 'quick' check (mode in ('quick', 'full')),
  product         jsonb not null default '{}'::jsonb,
  inputs          jsonb not null default '{}'::jsonb,
  results         jsonb,
  lender_terms_id uuid,
  unique (id, site_id),
  foreign key (site_id, org_id) references public.sites (id, org_id) on delete cascade,
  foreign key (lender_terms_id, org_id) references public.lender_terms (id, org_id)
    on delete set null (lender_terms_id)
);

create index scenarios_site_id_idx on public.scenarios (site_id);
create index scenarios_org_id_idx on public.scenarios (org_id);
create index scenarios_lender_terms_id_idx on public.scenarios (lender_terms_id);

create trigger scenarios_updated_at
  before update on public.scenarios
  for each row execute function private.set_updated_at();

create trigger scenarios_lock_columns
  before update on public.scenarios
  for each row execute function private.lock_columns('org_id', 'site_id');

-- The active scenario must belong to the same site.
alter table public.sites
  add constraint sites_active_scenario_fk
  foreign key (active_scenario_id, id) references public.scenarios (id, site_id)
  on delete set null (active_scenario_id);

-- ---------------------------------------------------------------------------
-- research_runs
-- ---------------------------------------------------------------------------

create table public.research_runs (
  id            uuid primary key default gen_random_uuid(),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  org_id        uuid not null,
  site_id       uuid not null,
  run_by        uuid default auth.uid() references auth.users (id) on delete set null,
  started_at    timestamptz not null default now(),
  finished_at   timestamptz,
  step_planning jsonb,
  step_claude   jsonb,
  step_sales    jsonb,
  model         text,
  searches      int not null default 0,
  cost_aud      numeric not null default 0,
  -- approved addition 3b: constrained status, including 'running'
  status        text not null default 'running'
                  check (status in ('running', 'ok', 'partial', 'failed')),
  error         text,
  foreign key (site_id, org_id) references public.sites (id, org_id) on delete cascade
);

create index research_runs_site_id_idx on public.research_runs (site_id);
create index research_runs_org_started_idx on public.research_runs (org_id, started_at);

create trigger research_runs_updated_at
  before update on public.research_runs
  for each row execute function private.set_updated_at();

create trigger research_runs_lock_columns
  before update on public.research_runs
  for each row execute function private.lock_columns('org_id', 'site_id', 'run_by');

-- ---------------------------------------------------------------------------
-- sales_evidence
-- ---------------------------------------------------------------------------

create table public.sales_evidence (
  id             uuid primary key default gen_random_uuid(),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  org_id         uuid not null,
  site_id        uuid not null,
  address        text not null,
  sold_date      date,
  price          numeric,
  land_m2        numeric,
  gfa_m2         numeric,
  beds           int,
  baths          int,
  cars           int,
  adjustment_pct numeric not null default 0,
  source         text not null default 'manual'
                   check (source in ('manual', 'paste', 'csv', 'claude', 'domain')),
  source_url     text,
  licensed       boolean not null default false, -- true = hide from public links
  included       boolean not null default true,
  unique (site_id, address, sold_date),
  foreign key (site_id, org_id) references public.sites (id, org_id) on delete cascade
);

create index sales_evidence_org_id_idx on public.sales_evidence (org_id);

create trigger sales_evidence_updated_at
  before update on public.sales_evidence
  for each row execute function private.set_updated_at();

create trigger sales_evidence_lock_columns
  before update on public.sales_evidence
  for each row execute function private.lock_columns('org_id', 'site_id');

-- ---------------------------------------------------------------------------
-- reports
-- ---------------------------------------------------------------------------

create table public.reports (
  id                uuid primary key default gen_random_uuid(),
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  org_id            uuid not null,
  site_id           uuid not null,
  scenario_id       uuid,
  version           int not null,
  snapshot          jsonb not null default '{}'::jsonb,
  pdf_path          text,
  docx_path         text,
  xlsx_path         text,
  published         boolean not null default false,
  public_token      text unique, -- random, for share links; served by a server route only
  public_expires_at timestamptz,
  foreign key (site_id, org_id) references public.sites (id, org_id) on delete cascade,
  -- snapshot is frozen, so the report survives its scenario being deleted
  foreign key (scenario_id, site_id) references public.scenarios (id, site_id)
    on delete set null (scenario_id)
);

create index reports_site_id_idx on public.reports (site_id);
create index reports_org_id_idx on public.reports (org_id);
create index reports_scenario_id_idx on public.reports (scenario_id);

create trigger reports_updated_at
  before update on public.reports
  for each row execute function private.set_updated_at();

create trigger reports_lock_columns
  before update on public.reports
  for each row execute function private.lock_columns('org_id', 'site_id');
