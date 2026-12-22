-- Package C2b: site evidence (plan docs/plans/package-c2b-site-evidence.md;
-- staging dry run shown to the owner first).
--
--   precedents        organisation-wide log of approvals (and refusals): who
--                     may read it: every member, Viewers included (DA records
--                     are public); write: Admins and Analysts; change: Admins
--                     and whoever entered the row; delete: Admins only
--   sites.facts       gains streetLots, proposedLots and flood
--   site_documents    gains the kind flood_certificate
--
-- No existing row is changed, and no request hash reads anything added here,
-- so no stored result or list count goes out of date.

-- ---------------------------------------------------------------------------
-- 1. precedents
-- ---------------------------------------------------------------------------

-- No column for an applicant, owner, objector or any other person, on purpose.
create table public.precedents (
  id               uuid primary key default gen_random_uuid(),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  org_id           uuid not null references public.organisations (id) on delete cascade,
  created_by       uuid default auth.uid() references auth.users (id) on delete set null,
  address          text not null check (char_length(address) between 3 and 200),
  -- Street and suburb, normalised by the app (roadKey): how a precedent finds
  -- sites in the same street.
  street_key       text not null check (char_length(street_key) between 3 and 200),
  suburb           text check (char_length(suburb) between 1 and 80),
  -- The LEP, as sites.council has it (e.g. "Inner West LEP 2022").
  council          text check (char_length(council) between 1 and 120),
  lot_dp           text check (char_length(lot_dp) between 1 and 120),
  da_number        text check (char_length(da_number) between 1 and 60),
  route            text not null check (route in ('DA', 'CDC', 'modification', 'review')),
  -- A pathway id from the rule packs, when it fits one.
  pathway          text check (pathway in ('kdr', 'dual_occ', 'dual_occ_torrens', 'semi_torrens')),
  outcome          text not null default 'approved' check (outcome in ('approved', 'refused', 'withdrawn')),
  -- Partial ISO dates: "2025", "2025-11" or "2025-11-21".
  lodged           text check (lodged ~ '^\d{4}(-\d{2}(-\d{2})?)?$'),
  decided          text check (decided ~ '^\d{4}(-\d{2}(-\d{2})?)?$'),
  months_to_decide numeric check (months_to_decide >= 0 and months_to_decide <= 60),
  site_area_m2     numeric check (site_area_m2 > 0),
  frontage_m       numeric check (frontage_m > 0),
  -- [{label, area_m2, frontage_m, gfa_m2}] for the approved lots or dwellings.
  lots             jsonb not null default '[]'::jsonb
                   check (jsonb_typeof(lots) = 'array' and jsonb_array_length(lots) <= 20),
  -- As approved: the whole site's for a dual occupancy, else the larger lot's.
  fsr              numeric check (fsr > 0 and fsr < 10),
  -- Figures read off drawings or cadastre rather than the consent ("~").
  approx           boolean not null default false,
  notes            text check (char_length(notes) <= 4000),
  source           text check (char_length(source) between 1 and 300),
  source_url       text check (char_length(source_url) between 8 and 1000)
);

create index precedents_org_street_idx on public.precedents (org_id, street_key);
create unique index precedents_org_da_number on public.precedents (org_id, lower(da_number))
  where da_number is not null;

create trigger precedents_updated_at
  before update on public.precedents
  for each row execute function private.set_updated_at();

create trigger precedents_lock_columns
  before update on public.precedents
  for each row execute function private.lock_columns('org_id', 'created_at', 'created_by');

create trigger precedents_audit
  after insert or update or delete on public.precedents
  for each row execute function private.audit_row_change();

alter table public.precedents enable row level security;

create policy precedents_select on public.precedents
  for select to authenticated
  using (private.is_member(org_id));

create policy precedents_insert on public.precedents
  for insert to authenticated
  with check (private.can_author(org_id) and created_by = (select auth.uid()));

create policy precedents_update on public.precedents
  for update to authenticated
  using (private.is_admin(org_id) or (private.can_author(org_id) and created_by = (select auth.uid())))
  with check (private.is_admin(org_id) or (private.can_author(org_id) and created_by = (select auth.uid())));

create policy precedents_delete on public.precedents
  for delete to authenticated
  using (private.is_admin(org_id));

revoke all on public.precedents from public, anon, authenticated, service_role;
grant select, insert, update, delete on public.precedents to authenticated, service_role;

comment on table public.precedents is
  'Approved (or refused) developments, organisation-wide (Package C2b). No names or contacts. Readable by every member. See docs/data-model.md.';

-- ---------------------------------------------------------------------------
-- 2. sites.facts: street lot survey, proposed lots, flood
-- ---------------------------------------------------------------------------

alter table public.sites
  drop constraint sites_facts_shape,
  add constraint sites_facts_shape check (
    jsonb_typeof(facts) = 'object'
    and facts - array['localProvisions', 'lotSizeMap', 'frontages', 'siteType', 'widthAtBuildingLine', 'lmr', 'siteArea', 'frontage', 'certificate', 'title', 'streetLots', 'proposedLots', 'flood'] = '{}'::jsonb
  );

comment on column public.sites.facts is
  'Site facts from the planning lookup, documents and the user: {localProvisions, lotSizeMap, frontages, siteType, widthAtBuildingLine, lmr, siteArea, frontage, certificate, title, streetLots, proposedLots, flood}, each {value, source, sourceUrl, authority, accepted, runId, at, by}. Viewers can read it: never a quote from a document. See docs/data-model.md.';

-- ---------------------------------------------------------------------------
-- 3. site_documents: council flood certificates
-- ---------------------------------------------------------------------------

alter table public.site_documents
  drop constraint site_documents_kind_check,
  add constraint site_documents_kind_check check (
    kind in ('certificate', 'contract', 'plan', 'sewer_diagram', 'quote', 'term_sheet', 'report', 'flood_certificate')
  );
