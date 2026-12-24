-- Package C3: the offer pack and the gate Prior to offer → Offer made
-- (staging dry run shown to the owner first).
--
-- Who may do what (the same as site_documents, C1):
--   site_offers rows, offer pack rows   read by Admins, and by Analysts who can
--                                       read the site; written by Admins and the
--                                       site's owner
--   offer pack PDFs                     Admins (2FA) and the site's owner only
--   Viewers                             nothing: the walk-away price is the
--                                       organisation's negotiating position
--
-- Nothing here changes a stored result or request hash: the engine request
-- reads none of it, and no existing row is touched beyond a column default.

-- ---------------------------------------------------------------------------
-- 1. site_offers: one row per site, only once someone edits its offer pack
-- ---------------------------------------------------------------------------

-- Not columns on sites: Viewers can read sites, and any new sites column would
-- make every saved Sites list value stale.
create table public.site_offers (
  id                uuid primary key default gen_random_uuid(),
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  org_id            uuid not null,
  site_id           uuid not null unique,
  updated_by        uuid default auth.uid() references auth.users (id) on delete set null,
  -- Margin on cost for the max offer and the walk-away price. Null = the default
  -- (the organisation's target; 15%).
  target_margin_pct numeric check (target_margin_pct between 5 and 50),
  min_margin_pct    numeric check (min_margin_pct between 0 and 50),
  -- Only what a person changed or added; the rest is worked out on read.
  --   conditions: [{"key", "text", "include", "custom"}]
  --   risks:      {"<risk key>": {"mitigation"}}
  conditions        jsonb not null default '[]'::jsonb,
  risks             jsonb not null default '{}'::jsonb,
  foreign key (site_id, org_id) references public.sites (id, org_id) on delete cascade,
  constraint site_offers_margins check (min_margin_pct <= target_margin_pct),
  constraint site_offers_conditions check (jsonb_typeof(conditions) = 'array' and jsonb_array_length(conditions) <= 100),
  constraint site_offers_risks check (jsonb_typeof(risks) = 'object')
);

create index site_offers_org_id_idx on public.site_offers (org_id);

create trigger site_offers_updated_at
  before update on public.site_offers
  for each row execute function private.set_updated_at();

create trigger site_offers_lock_columns
  before update on public.site_offers
  for each row execute function private.lock_columns('org_id', 'site_id', 'created_at');

create trigger site_offers_audit
  after insert or update or delete on public.site_offers
  for each row execute function private.audit_row_change();

comment on table public.site_offers is
  'A site''s offer pack settings (Package C3): margins, edited conditions and mitigations. No personal details. Hidden from Viewers. See docs/data-model.md.';

alter table public.site_offers enable row level security;

create policy site_offers_select on public.site_offers
  for select to authenticated
  using (private.can_author(org_id) and private.can_read_site(site_id));

create policy site_offers_insert on public.site_offers
  for insert to authenticated
  with check (private.can_write_site(site_id));

create policy site_offers_update on public.site_offers
  for update to authenticated
  using (private.can_write_site(site_id))
  with check (private.can_write_site(site_id));

create policy site_offers_delete on public.site_offers
  for delete to authenticated
  using (private.can_write_site(site_id));

revoke all on public.site_offers from public, anon, authenticated, service_role;
grant select, insert, update, delete on public.site_offers to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 2. reports: offer packs, each a frozen version with its PDF
-- ---------------------------------------------------------------------------

alter table public.reports
  add column kind       text not null default 'report' check (kind in ('report', 'offer_pack')),
  add column created_by uuid default auth.uid() references auth.users (id) on delete set null,
  -- An offer pack is never published or shared by link (Viewers read published
  -- reports), and its path is fixed by its own ids.
  add constraint reports_offer_pack check (
    kind <> 'offer_pack'
    or (
      not published
      and public_token is null
      and docx_path is null
      and xlsx_path is null
      and pdf_path is not null
      and pdf_path = org_id::text || '/' || site_id::text || '/' || id::text || '.pdf'
    )
  );

create unique index reports_offer_pack_version on public.reports (site_id, version) where kind = 'offer_pack';

create trigger reports_lock_kind
  before update on public.reports
  for each row execute function private.lock_columns('kind');

-- A saved pack is a record: a change is a new version.
create trigger reports_lock_offer_pack
  before update on public.reports
  for each row when (old.kind = 'offer_pack')
  execute function private.lock_columns('version', 'snapshot', 'pdf_path', 'created_at');

comment on column public.reports.kind is
  'report, or offer_pack (Package C3: internal, never published, PDF in the private bucket site-reports).';

-- ---------------------------------------------------------------------------
-- 3. The private bucket
-- ---------------------------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('site-reports', 'site-reports', false, 5242880, array['application/pdf']);

-- Admins and the site's owner. A path without an offer pack row is refused.
create function private.can_use_report_file(p_path text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.reports r
    where r.kind = 'offer_pack'
      and r.pdf_path = p_path
      and private.can_write_site(r.site_id)
  );
$$;

revoke execute on function private.can_use_report_file(text) from public, anon;
grant execute on function private.can_use_report_file(text) to authenticated, service_role;

create policy site_reports_files_select on storage.objects
  for select to authenticated
  using (bucket_id = 'site-reports' and private.can_use_report_file(name));

create policy site_reports_files_insert on storage.objects
  for insert to authenticated
  with check (bucket_id = 'site-reports' and private.can_use_report_file(name));

create policy site_reports_files_delete on storage.objects
  for delete to authenticated
  using (bucket_id = 'site-reports' and private.can_use_report_file(name));

-- No update policy: a saved PDF can't be replaced.

-- ---------------------------------------------------------------------------
-- 4. Gate waivers: Prior to offer → Offer made
-- ---------------------------------------------------------------------------

-- "The max offer and walk-away price calculate" can't be waived: no key.
alter table public.sites
  drop constraint sites_gate_waivers_shape,
  add constraint sites_gate_waivers_shape check (
    jsonb_typeof(gate_waivers) = 'object'
    and gate_waivers - array[
      'quick.lookup', 'quick.areaFrontage', 'quick.zone', 'quick.price',
      'full.differences', 'full.unconfirmed', 'full.research', 'full.sales',
      'full.duplicates', 'full.couldntCheck', 'full.pathway',
      'offer.verdict', 'offer.certificate', 'offer.contract', 'offer.readings',
      'offer.contributions', 'offer.terms', 'offer.demolition', 'offer.build',
      'offer.streetLots', 'offer.flood', 'offer.openItems', 'offer.pack'
    ] = '{}'::jsonb
  );

-- ---------------------------------------------------------------------------
-- 5. Audit log: don't copy mitigations when a row is deleted
-- ---------------------------------------------------------------------------

-- Adds risks to the columns left out of a deleted row's copy (conditions and
-- snapshot already are).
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
                       'risks'];
$$;
